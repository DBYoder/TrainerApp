import type { Ride, RideSummary } from '../core/ride';
import type { Workout } from '../core/workout';

export interface Profile {
  id: string;
  name: string;
  ftp: number;
  weightKg: number;
  /** ERG intensity change per shift click, as a fraction of FTP (default 0.02). */
  shiftStep?: number;
}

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

/** Everything the app persists, keyed by profile id where per-rider. */
export interface Snapshot {
  profiles: Profile[];
  activeId: string;
  /** profileId -> ISO date (YYYY-MM-DD) -> scheduled items, in order */
  schedule: Record<string, Record<string, ScheduledItem[]>>;
  /** profileId -> applied plans */
  plans: Record<string, PlanInstance[]>;
  /** profileId -> custom workouts */
  custom: Record<string, Workout[]>;
  /** profileId -> ride summaries, newest first (full sample data is fetched with getRide) */
  rides: Record<string, RideSummary[]>;
}

export interface DatedItem {
  date: string;
  item: ScheduledItem;
}

/**
 * Persistence operations. Implementations: SQLite (Electron main process, reached
 * over IPC) and localStorage (plain browser, used for development and tests).
 * Every argument and result is plain JSON so the interface can cross IPC.
 */
export interface Repository {
  load(): Promise<Snapshot>;
  upsertProfile(p: Profile): Promise<void>;
  /** Deletes the profile and everything that belongs to it. */
  deleteProfile(id: string): Promise<void>;
  setActive(id: string): Promise<void>;
  addScheduled(profileId: string, date: string, item: ScheduledItem): Promise<void>;
  removeScheduled(profileId: string, itemId: string): Promise<void>;
  moveScheduled(profileId: string, itemId: string, date: string): Promise<void>;
  /** Adds a plan instance and its scheduled items atomically. */
  addPlan(profileId: string, instance: PlanInstance, items: DatedItem[]): Promise<void>;
  /** Removes the instance and every scheduled item that came from it. */
  removePlan(profileId: string, instanceId: string): Promise<void>;
  saveCustomWorkout(profileId: string, w: Workout): Promise<void>;
  deleteCustomWorkout(profileId: string, workoutId: string): Promise<void>;
  saveRide(profileId: string, ride: Ride): Promise<void>;
  getRide(profileId: string, rideId: string): Promise<Ride | null>;
  deleteRide(profileId: string, rideId: string): Promise<void>;
  /** Replace-all import, used once to migrate older localStorage data. */
  importSnapshot(s: Snapshot): Promise<void>;
}

export const REPOSITORY_METHODS = [
  'load', 'upsertProfile', 'deleteProfile', 'setActive', 'addScheduled', 'removeScheduled', 'moveScheduled',
  'addPlan', 'removePlan', 'saveCustomWorkout', 'deleteCustomWorkout', 'saveRide', 'getRide', 'deleteRide', 'importSnapshot',
] as const satisfies ReadonlyArray<keyof Repository>;

export function emptySnapshot(): Snapshot {
  return { profiles: [], activeId: '', schedule: {}, plans: {}, custom: {}, rides: {} };
}
