// Training plans: fixed, non-adaptive schedules of library workouts.

/** Day of week, Monday = 0 ... Sunday = 6. */
export type Dow = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface PlanDay {
  dow: Dow;
  workoutId: string;
}

export interface PlanWeek {
  days: PlanDay[];
  /** Precomputed at build time so plan lists need no library. */
  tss: number;
  seconds: number;
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  focus: string;
  daysPerWeek: number;
  weeks: PlanWeek[];
}

export interface PlannedEntry {
  date: string; // YYYY-MM-DD
  workoutId: string;
  week: number; // 1-based
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Add days to an ISO date without timezone surprises (UTC arithmetic). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Monday = 0 ... Sunday = 6 for an ISO date. */
export function dowOf(iso: string): Dow {
  const [y, m, d] = iso.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) as Dow;
}

/** The Monday on or after the given date. */
export function nextMonday(iso: string): string {
  const dow = dowOf(iso);
  return dow === 0 ? iso : addDays(iso, 7 - dow);
}

/** Expand a plan into dated entries. `startMonday` must be a Monday. */
export function expandPlan(plan: Plan, startMonday: string): PlannedEntry[] {
  if (dowOf(startMonday) !== 0) throw new Error(`plan start ${startMonday} is not a Monday`);
  const out: PlannedEntry[] = [];
  plan.weeks.forEach((week, wi) => {
    for (const day of week.days) {
      out.push({ date: addDays(startMonday, wi * 7 + day.dow), workoutId: day.workoutId, week: wi + 1 });
    }
  });
  return out;
}

/** Last day of the plan. */
export function planEnd(plan: Plan, startMonday: string): string {
  return addDays(startMonday, plan.weeks.length * 7 - 1);
}

/**
 * The Monday to start on so the plan finishes on or before `event` (its last day is a
 * Sunday, so an event midweek leaves the plan ending the Sunday before it).
 */
export function startForFinish(plan: Plan, event: string): string {
  const earliest = addDays(event, -(plan.weeks.length * 7 - 1));
  const dow = dowOf(earliest);
  return dow === 0 ? earliest : addDays(earliest, -dow);
}
