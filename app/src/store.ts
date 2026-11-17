import { create } from 'zustand';
import type { Workout } from './core/workout';
import { SEED_WORKOUTS } from './data/seed';
import { useEffect } from 'react';
import { expandPlan } from './core/plan';
import type { Plan } from './core/plan';

export interface Profile {
  id: string;
  name: string;
  ftp: number;
  weightKg: number;
}

export type View = 'calendar' | 'plans' | 'library' | 'builder' | 'ride' | 'profiles';

export interface ScheduledItem {
  id: string;
  workoutId: string;
  /** Set when the item came from an applied plan. */
  planInstanceId?: string;
}

export interface PlanInstance {
  id: string;
  planId: string;
  startDate: string;
}

interface Persisted {
  profiles: Profile[];
  activeId: string;
  /** profileId -> ISO date (YYYY-MM-DD) -> scheduled items */
  schedule: Record<string, Record<string, ScheduledItem[]>>;
  /** profileId -> applied plans */
  plans: Record<string, PlanInstance[]>;
  /** profileId -> custom workouts */
  custom: Record<string, Workout[]>;
}

interface State extends Persisted {
  view: View;
  editing: Workout | null;
  rideWorkoutId: string | null;
  library: Workout[] | null;
  setLibrary: (w: Workout[]) => void;
  setView: (v: View) => void;
  setActive: (id: string) => void;
  addProfile: (name: string, ftp: number, weightKg: number) => void;
  updateProfile: (id: string, patch: Partial<Omit<Profile, 'id'>>) => void;
  removeProfile: (id: string) => void;
  scheduleWorkout: (date: string, workoutId: string) => void;
  unscheduleWorkout: (date: string, itemId: string) => void;
  applyPlan: (plan: Plan, startMonday: string) => void;
  removePlanInstance: (instanceId: string) => void;
  saveWorkout: (w: Workout) => void;
  deleteWorkout: (id: string) => void;
  editWorkout: (w: Workout | null) => void;
  startRide: (workoutId: string) => void;
}

const KEY = 'cadence.v1';
const uid = () => Math.random().toString(36).slice(2, 10);

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Persisted;
      if (p.profiles?.length) return migrate(p);
    }
  } catch {
    /* fall through to defaults */
  }
  return {
    profiles: [{ id: 'p1', name: 'Rider 1', ftp: 200, weightKg: 75 }],
    activeId: 'p1',
    schedule: {},
    plans: {},
    custom: {},
  };
}

/** Older saves stored plain workout-id strings per day and had no plans. */
function migrate(p: Persisted): Persisted {
  const schedule: Persisted['schedule'] = {};
  for (const [pid, days] of Object.entries(p.schedule ?? {})) {
    schedule[pid] = {};
    for (const [date, items] of Object.entries(days)) {
      schedule[pid][date] = (items as unknown as Array<string | ScheduledItem>).map((it) =>
        typeof it === 'string' ? { id: uid(), workoutId: it } : it,
      );
    }
  }
  return { ...p, schedule, plans: p.plans ?? {}, custom: p.custom ?? {} };
}


export const useStore = create<State>((set, get) => {
  const persist = () => {
    const { profiles, activeId, schedule, plans, custom } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ profiles, activeId, schedule, plans, custom }));
    } catch {
      /* storage unavailable */
    }
  };
  const update = (fn: (s: State) => Partial<State>) => {
    set(fn);
    persist();
  };
  return {
    ...load(),
    view: 'calendar',
    editing: null,
    rideWorkoutId: null,
    library: null,
    setLibrary: (library) => set({ library }),
    setView: (view) => set({ view }),
    setActive: (activeId) => update(() => ({ activeId })),
    addProfile: (name, ftp, weightKg) =>
      update((s) => {
        const id = uid();
        return { profiles: [...s.profiles, { id, name, ftp, weightKg }], activeId: id };
      }),
    updateProfile: (id, patch) =>
      update((s) => ({ profiles: s.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
    removeProfile: (id) =>
      update((s) => {
        if (s.profiles.length <= 1) return {};
        const profiles = s.profiles.filter((p) => p.id !== id);
        const { [id]: _a, ...schedule } = s.schedule;
        const { [id]: _b, ...custom } = s.custom;
        const { [id]: _c, ...plans } = s.plans;
        return { profiles, schedule, plans, custom, activeId: s.activeId === id ? profiles[0].id : s.activeId };
      }),
    scheduleWorkout: (date, workoutId) =>
      update((s) => {
        const mine = s.schedule[s.activeId] ?? {};
        const item: ScheduledItem = { id: uid(), workoutId };
        return { schedule: { ...s.schedule, [s.activeId]: { ...mine, [date]: [...(mine[date] ?? []), item] } } };
      }),
    unscheduleWorkout: (date, itemId) =>
      update((s) => {
        const mine = { ...(s.schedule[s.activeId] ?? {}) };
        const list = (mine[date] ?? []).filter((it) => it.id !== itemId);
        if (list.length) mine[date] = list;
        else delete mine[date];
        return { schedule: { ...s.schedule, [s.activeId]: mine } };
      }),
    applyPlan: (plan, startMonday) =>
      update((s) => {
        const instance: PlanInstance = { id: uid(), planId: plan.id, startDate: startMonday };
        const mine = { ...(s.schedule[s.activeId] ?? {}) };
        for (const e of expandPlan(plan, startMonday)) {
          mine[e.date] = [...(mine[e.date] ?? []), { id: uid(), workoutId: e.workoutId, planInstanceId: instance.id }];
        }
        return {
          schedule: { ...s.schedule, [s.activeId]: mine },
          plans: { ...s.plans, [s.activeId]: [...(s.plans[s.activeId] ?? []), instance] },
        };
      }),
    removePlanInstance: (instanceId) =>
      update((s) => {
        const mine: Record<string, ScheduledItem[]> = {};
        for (const [date, items] of Object.entries(s.schedule[s.activeId] ?? {})) {
          const keep = items.filter((it) => it.planInstanceId !== instanceId);
          if (keep.length) mine[date] = keep;
        }
        return {
          schedule: { ...s.schedule, [s.activeId]: mine },
          plans: { ...s.plans, [s.activeId]: (s.plans[s.activeId] ?? []).filter((i) => i.id !== instanceId) },
        };
      }),
    saveWorkout: (w) =>
      update((s) => {
        const mine = s.custom[s.activeId] ?? [];
        const next = mine.some((x) => x.id === w.id) ? mine.map((x) => (x.id === w.id ? w : x)) : [...mine, w];
        return { custom: { ...s.custom, [s.activeId]: next } };
      }),
    deleteWorkout: (id) =>
      update((s) => ({
        custom: { ...s.custom, [s.activeId]: (s.custom[s.activeId] ?? []).filter((w) => w.id !== id) },
      })),
    editWorkout: (editing) => set({ editing, view: 'builder' }),
    startRide: (rideWorkoutId) => set({ rideWorkoutId, view: 'ride' }),
  };
});

export const newId = uid;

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
