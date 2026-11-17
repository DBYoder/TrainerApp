import { emptySnapshot } from './types';
import type { DatedItem, PlanInstance, Profile, Repository, ScheduledItem, Snapshot } from './types';
import type { Ride, RideSummary } from '../core/ride';
import type { Workout } from '../core/workout';
import { LEGACY_KEY, parseLegacy } from './legacy';

/** Browser-only fallback (development in a plain browser, and tests). */
export class LocalStorageRepository implements Repository {
  constructor(private key = LEGACY_KEY) {}

  private read(): Snapshot {
    try {
      return parseLegacy(localStorage.getItem(this.key)) ?? emptySnapshot();
    } catch {
      return emptySnapshot();
    }
  }

  private write(s: Snapshot): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(s));
    } catch {
      /* storage unavailable */
    }
  }

  private edit(fn: (s: Snapshot) => void): Promise<void> {
    const s = this.read();
    fn(s);
    this.write(s);
    return Promise.resolve();
  }

  private readRides(): Record<string, Ride[]> {
    try {
      return JSON.parse(localStorage.getItem(`${this.key}.rides`) ?? '{}') as Record<string, Ride[]>;
    } catch {
      return {};
    }
  }

  private writeRides(r: Record<string, Ride[]>): Promise<void> {
    localStorage.setItem(`${this.key}.rides`, JSON.stringify(r));
    return Promise.resolve();
  }

  async load(): Promise<Snapshot> {
    const s = this.read();
    for (const [pid, list] of Object.entries(this.readRides())) {
      s.rides[pid] = list
        .map(({ data: _d, ...summary }): RideSummary => summary)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    }
    return s;
  }
  saveRide(profileId: string, ride: Ride) {
    const all = this.readRides();
    const list = (all[profileId] ??= []);
    const i = list.findIndex((r) => r.id === ride.id);
    if (i >= 0) list[i] = ride;
    else list.push(ride);
    return this.writeRides(all);
  }
  async getRide(profileId: string, rideId: string): Promise<Ride | null> {
    return (this.readRides()[profileId] ?? []).find((r) => r.id === rideId) ?? null;
  }
  deleteRide(profileId: string, rideId: string) {
    const all = this.readRides();
    all[profileId] = (all[profileId] ?? []).filter((r) => r.id !== rideId);
    return this.writeRides(all);
  }
  upsertProfile(p: Profile) {
    return this.edit((s) => {
      const i = s.profiles.findIndex((x) => x.id === p.id);
      if (i >= 0) s.profiles[i] = p;
      else s.profiles.push(p);
      if (!s.activeId) s.activeId = p.id;
    });
  }
  deleteProfile(id: string) {
    return this.edit((s) => {
      s.profiles = s.profiles.filter((p) => p.id !== id);
      delete s.schedule[id];
      delete s.plans[id];
      delete s.custom[id];
      try { const r = this.readRides(); delete r[id]; localStorage.setItem(`${this.key}.rides`, JSON.stringify(r)); } catch { /* ignore */ }
      if (s.activeId === id) s.activeId = s.profiles[0]?.id ?? '';
    });
  }
  setActive(id: string) {
    return this.edit((s) => { s.activeId = id; });
  }
  addScheduled(profileId: string, date: string, item: ScheduledItem) {
    return this.edit((s) => {
      ((s.schedule[profileId] ??= {})[date] ??= []).push(item);
    });
  }
  removeScheduled(profileId: string, itemId: string) {
    return this.edit((s) => {
      const days = s.schedule[profileId] ?? {};
      for (const date of Object.keys(days)) {
        days[date] = days[date].filter((i) => i.id !== itemId);
        if (!days[date].length) delete days[date];
      }
    });
  }
  moveScheduled(profileId: string, itemId: string, date: string) {
    return this.edit((s) => {
      const days = s.schedule[profileId] ?? {};
      let moved: ScheduledItem | undefined;
      for (const d of Object.keys(days)) {
        const hit = days[d].find((i) => i.id === itemId);
        if (hit) {
          moved = hit;
          days[d] = days[d].filter((i) => i.id !== itemId);
          if (!days[d].length) delete days[d];
        }
      }
      if (moved) (days[date] ??= []).push(moved);
      s.schedule[profileId] = days;
    });
  }
  addPlan(profileId: string, instance: PlanInstance, items: DatedItem[]) {
    return this.edit((s) => {
      (s.plans[profileId] ??= []).push(instance);
      for (const { date, item } of items) {
        ((s.schedule[profileId] ??= {})[date] ??= []).push({ ...item, planInstanceId: instance.id });
      }
    });
  }
  removePlan(profileId: string, instanceId: string) {
    return this.edit((s) => {
      s.plans[profileId] = (s.plans[profileId] ?? []).filter((i) => i.id !== instanceId);
      if (!s.plans[profileId].length) delete s.plans[profileId];
      const days = s.schedule[profileId] ?? {};
      for (const date of Object.keys(days)) {
        days[date] = days[date].filter((i) => i.planInstanceId !== instanceId);
        if (!days[date].length) delete days[date];
      }
    });
  }
  saveCustomWorkout(profileId: string, w: Workout) {
    return this.edit((s) => {
      const list = (s.custom[profileId] ??= []);
      const i = list.findIndex((x) => x.id === w.id);
      if (i >= 0) list[i] = w;
      else list.push(w);
    });
  }
  deleteCustomWorkout(profileId: string, workoutId: string) {
    return this.edit((s) => {
      s.custom[profileId] = (s.custom[profileId] ?? []).filter((w) => w.id !== workoutId);
      if (!s.custom[profileId].length) delete s.custom[profileId];
    });
  }
  importSnapshot(snapshot: Snapshot) {
    return this.edit((s) => Object.assign(s, { ...snapshot, rides: {} }));
  }
}
