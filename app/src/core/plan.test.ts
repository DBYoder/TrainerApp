import { describe, expect, it } from 'vitest';
import plansData from '../data/plans.json';
import library from '../data/library.json';
import { addDays, dowOf, expandPlan, nextMonday, planEnd, startForFinish } from './plan';
import type { Plan } from './plan';

const plans = plansData as unknown as Plan[];
const ids = new Set((library as Array<{ id: string }>).map((w) => w.id));

describe('date helpers', () => {
  it('computes weekday and next Monday', () => {
    expect(dowOf('2026-11-16')).toBe(0); // Monday
    expect(dowOf('2026-11-22')).toBe(6);
    expect(nextMonday('2026-11-17')).toBe('2026-11-23');
    expect(nextMonday('2026-11-16')).toBe('2026-11-16');
  });
  it('adds days across month and DST boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
  });
});

describe('startForFinish', () => {
  const eight = { weeks: Array(8).fill({}) } as unknown as Plan;
  it('starts 8 weeks before a Sunday event, on a Monday', () => {
    const start = startForFinish(eight, '2027-01-17'); // a Sunday
    expect(dowOf(start)).toBe(0);
    expect(planEnd(eight, start)).toBe('2027-01-17');
  });
  it('finishes on or before a midweek event', () => {
    const start = startForFinish(eight, '2027-01-20'); // a Wednesday
    expect(dowOf(start)).toBe(0);
    expect(planEnd(eight, start) <= '2027-01-20').toBe(true);
    expect(planEnd(eight, start) > addDays('2027-01-20', -7)).toBe(true);
  });
});

describe('plans', () => {
  it('only references workouts in the library', () => {
    for (const p of plans) for (const w of p.weeks) for (const d of w.days) expect(ids.has(d.workoutId)).toBe(true);
  });
  it('has coherent weeks', () => {
    for (const p of plans) {
      expect(p.weeks.length).toBeGreaterThanOrEqual(6);
      for (const w of p.weeks) {
        expect(w.days.length).toBe(p.daysPerWeek);
        expect(new Set(w.days.map((d) => d.dow)).size).toBe(w.days.length);
        expect(w.tss).toBeGreaterThan(0);
      }
    }
  });
  it('expands onto dates and rejects non-Mondays', () => {
    const p = plans[0];
    const entries = expandPlan(p, '2026-11-23');
    expect(entries).toHaveLength(p.weeks.reduce((n, w) => n + w.days.length, 0));
    expect(entries[0].date >= '2026-11-23').toBe(true);
    expect(entries.every((e) => dowOf(e.date) === p.weeks[e.week - 1].days.find((d) => d.workoutId === e.workoutId)!.dow)).toBe(true);
    expect(() => expandPlan(p, '2026-11-24')).toThrow();
  });
});
