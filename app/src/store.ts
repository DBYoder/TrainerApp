import { useEffect } from 'react';
import { create } from 'zustand';
import { expandPlan } from './core/plan';
import type { Plan } from './core/plan';
import type { Ride, RideSummary } from './core/ride';
import type { Workout } from './core/workout';
import { SEED_WORKOUTS } from './data/seed';
import { makeBackup, parseBackup, restoreBackup } from './storage/backup';
import type { Backup } from './storage/backup';
import { createRepository, markLegacyMigrated, readLegacyForMigration } from './storage';
import type { PlanInstance, Profile, Repository, ScheduledItem, Snapshot } from './storage/types';

export type { PlanInstance, Profile, ScheduledItem };
export type View = 'calendar' | 'plans' | 'library' | 'builder' | 'ride' | 'history' | 'profiles';

interface State extends Snapshot {
  ready: boolean;
  /** Last persistence failure, shown as a banner. */
  error: string | null;
  view: View;
  editing: Workout | null;
  rideWorkoutId: string | null;
  /** Calendar entry the current ride will complete. */
  rideScheduledItemId: string | null;
  library: Workout[] | null;
  hydrate: () => Promise<void>;
  dismissError: () => void;
  exportBackup: () => Promise<Backup>;
  restoreFromBackup: (text: string) => Promise<void>;
  setLibrary: (w: Workout[]) => void;
  setView: (v: View) => void;
  setActive: (id: string) => void;
  addProfile: (name: string, ftp: number, weightKg: number) => void;
  updateProfile: (id: string, patch: Partial<Omit<Profile, 'id'>>) => void;
  removeProfile: (id: string) => void;
  scheduleWorkout: (date: string, workoutId: string) => void;
  unscheduleWorkout: (date: string, itemId: string) => void;
  moveScheduled: (itemId: string, toDate: string) => void;
  applyPlan: (plan: Plan, startMonday: string) => void;
  removePlanInstance: (instanceId: string) => void;
  saveWorkout: (w: Workout) => void;
  deleteWorkout: (id: string) => void;
  editWorkout: (w: Workout | null) => void;
  startRide: (workoutId: string, scheduledItemId?: string) => void;
  saveRide: (ride: Ride) => void;
  deleteRide: (id: string) => void;
  fetchRide: (id: string) => Promise<Ride | null>;
}

export const newId = () => Math.random().toString(36).slice(2, 10);

let repo: Repository | null = null;
const getRepo = () => (repo ??= createRepository());

/** Swap the repository (tests). */
export function setRepository(r: Repository | null): void {
  repo = r;
}

export const useStore = create<State>((set, get) => {
  /** Apply a state change now, then persist it; a failed write shows a banner. */
  const run = (change: (s: State) => Partial<State>, persist: (r: Repository, s: State) => Promise<void>) => {
    set(change);
    persist(getRepo(), get()).catch((e: unknown) =>
      set({ error: `Could not save your changes: ${e instanceof Error ? e.message : String(e)}` }),
    );
  };

  return {
    profiles: [],
    activeId: '',
    schedule: {},
    plans: {},
    custom: {},
    rides: {},
    ready: false,
    error: null,
    view: 'calendar',
    editing: null,
    rideWorkoutId: null,
    rideScheduledItemId: null,
    library: null,

    hydrate: async () => {
      try {
        const r = getRepo();
        let snap = await r.load();
        if (snap.profiles.length === 0) {
          const legacy = readLegacyForMigration();
          if (legacy) {
            await r.importSnapshot(legacy);
            markLegacyMigrated();
          } else {
            await r.upsertProfile({ id: newId(), name: 'Rider 1', ftp: 200, weightKg: 75 });
          }
          snap = await r.load();
        }
        if (snap.activeId) await r.setActive(snap.activeId);
        set({ ...snap, ready: true, error: null });
      } catch (e) {
        set({ error: `Could not open your data: ${e instanceof Error ? e.message : String(e)}` });
      }
    },
    dismissError: () => set({ error: null }),
    exportBackup: () => makeBackup(getRepo()),
    restoreFromBackup: async (text) => {
      const backup = parseBackup(text); // throws a readable error for bad files
      const r = getRepo();
      await restoreBackup(r, backup);
      const snap = await r.load();
      if (snap.activeId) await r.setActive(snap.activeId);
      set({ ...snap, editing: null, rideWorkoutId: null, rideScheduledItemId: null });
    },
    setLibrary: (library) => set({ library }),
    setView: (view) => set({ view }),

    setActive: (id) => run(() => ({ activeId: id }), (r) => r.setActive(id)),
    addProfile: (name, ftp, weightKg) => {
      const p: Profile = { id: newId(), name, ftp, weightKg };
      run(
        (s) => ({ profiles: [...s.profiles, p], activeId: p.id }),
        async (r) => {
          await r.upsertProfile(p);
          await r.setActive(p.id);
        },
      );
    },
    updateProfile: (id, patch) =>
      run(
        (s) => ({ profiles: s.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)) }),
        (r, s) => r.upsertProfile(s.profiles.find((p) => p.id === id)!),
      ),
    removeProfile: (id) => {
      if (get().profiles.length <= 1) return;
      run(
        (s) => {
          const profiles = s.profiles.filter((p) => p.id !== id);
          const { [id]: _a, ...schedule } = s.schedule;
          const { [id]: _b, ...custom } = s.custom;
          const { [id]: _c, ...plans } = s.plans;
          const { [id]: _d, ...rides } = s.rides;
          return { profiles, schedule, plans, custom, rides, activeId: s.activeId === id ? profiles[0].id : s.activeId };
        },
        async (r, s) => {
          await r.deleteProfile(id);
          await r.setActive(s.activeId);
        },
      );
    },

    scheduleWorkout: (date, workoutId) => {
      const item: ScheduledItem = { id: newId(), workoutId };
      const pid = get().activeId;
      run(
        (s) => {
          const mine = s.schedule[pid] ?? {};
          return { schedule: { ...s.schedule, [pid]: { ...mine, [date]: [...(mine[date] ?? []), item] } } };
        },
        (r) => r.addScheduled(pid, date, item),
      );
    },
    unscheduleWorkout: (date, itemId) => {
      const pid = get().activeId;
      run(
        (s) => {
          const mine = { ...(s.schedule[pid] ?? {}) };
          const list = (mine[date] ?? []).filter((it) => it.id !== itemId);
          if (list.length) mine[date] = list;
          else delete mine[date];
          return { schedule: { ...s.schedule, [pid]: mine } };
        },
        (r) => r.removeScheduled(pid, itemId),
      );
    },
    moveScheduled: (itemId, toDate) => {
      const pid = get().activeId;
      run(
        (s) => {
          const mine: Record<string, ScheduledItem[]> = {};
          let moved: ScheduledItem | undefined;
          for (const [date, items] of Object.entries(s.schedule[pid] ?? {})) {
            const keep = items.filter((it) => {
              if (it.id === itemId) { moved = it; return false; }
              return true;
            });
            if (keep.length) mine[date] = keep;
          }
          if (moved) mine[toDate] = [...(mine[toDate] ?? []), moved];
          return { schedule: { ...s.schedule, [pid]: mine } };
        },
        (r) => r.moveScheduled(pid, itemId, toDate),
      );
    },
    applyPlan: (plan, startMonday) => {
      const pid = get().activeId;
      const instance: PlanInstance = { id: newId(), planId: plan.id, startDate: startMonday };
      const items = expandPlan(plan, startMonday).map((e) => ({
        date: e.date,
        item: { id: newId(), workoutId: e.workoutId, planInstanceId: instance.id } as ScheduledItem,
      }));
      run(
        (s) => {
          const mine = { ...(s.schedule[pid] ?? {}) };
          for (const { date, item } of items) mine[date] = [...(mine[date] ?? []), item];
          return {
            schedule: { ...s.schedule, [pid]: mine },
            plans: { ...s.plans, [pid]: [...(s.plans[pid] ?? []), instance] },
          };
        },
        (r) => r.addPlan(pid, instance, items),
      );
    },
    removePlanInstance: (instanceId) => {
      const pid = get().activeId;
      run(
        (s) => {
          const mine: Record<string, ScheduledItem[]> = {};
          for (const [date, items] of Object.entries(s.schedule[pid] ?? {})) {
            const keep = items.filter((it) => it.planInstanceId !== instanceId);
            if (keep.length) mine[date] = keep;
          }
          return {
            schedule: { ...s.schedule, [pid]: mine },
            plans: { ...s.plans, [pid]: (s.plans[pid] ?? []).filter((i) => i.id !== instanceId) },
          };
        },
        (r) => r.removePlan(pid, instanceId),
      );
    },

    saveWorkout: (w) => {
      const pid = get().activeId;
      run(
        (s) => {
          const mine = s.custom[pid] ?? [];
          const next = mine.some((x) => x.id === w.id) ? mine.map((x) => (x.id === w.id ? w : x)) : [...mine, w];
          return { custom: { ...s.custom, [pid]: next } };
        },
        (r) => r.saveCustomWorkout(pid, w),
      );
    },
    deleteWorkout: (id) => {
      const pid = get().activeId;
      run(
        (s) => ({ custom: { ...s.custom, [pid]: (s.custom[pid] ?? []).filter((w) => w.id !== id) } }),
        (r) => r.deleteCustomWorkout(pid, id),
      );
    },
    editWorkout: (editing) => set({ editing, view: 'builder' }),
    startRide: (rideWorkoutId, scheduledItemId) =>
      set({ rideWorkoutId, rideScheduledItemId: scheduledItemId ?? null, view: 'ride' }),
    saveRide: (ride) => {
      const pid = get().activeId;
      const { data: _data, ...summary } = ride;
      run(
        (s) => {
          const others = (s.rides[pid] ?? []).filter((r) => r.id !== ride.id);
          const list: RideSummary[] = [summary, ...others].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
          return { rides: { ...s.rides, [pid]: list } };
        },
        (r) => r.saveRide(pid, ride),
      );
    },
    deleteRide: (id) => {
      const pid = get().activeId;
      run(
        (s) => ({ rides: { ...s.rides, [pid]: (s.rides[pid] ?? []).filter((r) => r.id !== id) } }),
        (r) => r.deleteRide(pid, id),
      );
    },
    fetchRide: (id) => getRepo().getRide(get().activeId, id),
  };
});

export function useActiveProfile(): Profile {
  const { profiles, activeId } = useStore();
  return profiles.find((p) => p.id === activeId) ?? profiles[0];
}

let libraryRequested = false;

/** The imported library is ~4 MB of JSON, so it loads lazily after first paint. */
export function useWorkouts(): Workout[] {
  const { custom, activeId, library, setLibrary } = useStore();
  useEffect(() => {
    if (library || libraryRequested) return;
    libraryRequested = true;
    import('./data/library.json').then((m) => setLibrary(m.default as unknown as Workout[]));
  }, [library, setLibrary]);
  return [...(library ?? SEED_WORKOUTS), ...(custom[activeId] ?? [])];
}
