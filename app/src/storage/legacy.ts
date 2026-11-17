import type { Snapshot } from './types';

export const LEGACY_KEY = 'cadence.v1';
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Parse a saved localStorage blob from any earlier version into a Snapshot.
 * v1 stored plain workout-id strings per day and had no plans.
 * Returns null if the blob is missing or unusable.
 */
export function parseLegacy(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Snapshot>;
    if (!p.profiles?.length) return null;
    const schedule: Snapshot['schedule'] = {};
    for (const [pid, days] of Object.entries(p.schedule ?? {})) {
      schedule[pid] = {};
      for (const [date, items] of Object.entries(days)) {
        schedule[pid][date] = (items as unknown as Array<string | { id: string; workoutId: string }>).map((it) =>
          typeof it === 'string' ? { id: uid(), workoutId: it } : (it as Snapshot['schedule'][string][string][number]),
        );
      }
    }
    return {
      profiles: p.profiles,
      activeId: p.activeId && p.profiles.some((x) => x.id === p.activeId) ? p.activeId : p.profiles[0].id,
      schedule,
      plans: p.plans ?? {},
      custom: p.custom ?? {},
      rides: {},
    };
  } catch {
    return null;
  }
}
