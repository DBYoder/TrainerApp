import { describe, expect, it } from 'vitest';
import { loadSeries } from './load';
import { ZONES, bestAverage, estimateFtp, zoneWatts } from './zones';

describe('loadSeries', () => {
  it('converges to a constant daily TSS and gives a positive form after rest', () => {
    const actual: Record<string, number> = {};
    let d = new Date(Date.UTC(2026, 0, 1));
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    const days: string[] = [];
    for (let i = 0; i < 200; i++) { days.push(iso(d)); actual[iso(d)] = 100; d = new Date(d.getTime() + 864e5); }
    const s = loadSeries(actual, {}, days[0], days[199], '2099-01-01');
    expect(s.at(-1)!.ctl).toBeGreaterThan(98);
    expect(s.at(-1)!.atl).toBeGreaterThan(99.9);
    // a rest week drops ATL faster than CTL, so form turns positive
    const rest = loadSeries(actual, {}, days[0], '2026-07-25', '2099-01-01');
    const after = loadSeries({ ...actual, ...Object.fromEntries(days.slice(190).map((x) => [x, 0])) }, {}, days[0], days[199], '2099-01-01');
    expect(after.at(-1)!.tsb).toBeGreaterThan(0);
    expect(rest.length).toBeGreaterThan(0);
  });

  it('projects from the plan only after today', () => {
    const s = loadSeries({ '2026-11-01': 50 }, { '2026-11-01': 999, '2026-11-03': 80 }, '2026-11-01', '2026-11-03', '2026-11-02');
    expect(s.map((p) => [p.tss, p.projected])).toEqual([[50, false], [0, false], [80, true]]);
  });
});

describe('zones and FTP', () => {
  it('computes zone watts', () => {
    expect(zoneWatts(ZONES[3], 250)).toEqual({ low: 228, high: 263 });
    expect(zoneWatts(ZONES[6], 250).high).toBeNull();
  });
  it('finds the best average', () => {
    expect(bestAverage([100, 100, 300, 300, 100], 2)).toBe(300);
    expect(bestAverage([1, 2], 5)).toBeNull();
  });
  it('estimates FTP only when the ride is long enough', () => {
    expect(estimateFtp(Array(300).fill(300))).toEqual([]);
    const e = estimateFtp(Array(1500).fill(300));
    expect(e.map((x) => [x.method, x.watts])).toEqual([['20 minute test', 285], ['ramp test', 225]]);
  });
});
