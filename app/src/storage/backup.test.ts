import { afterEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup, restoreBackup } from './backup';
import { SqliteRepository } from './sqlite';
import type { Ride } from '../core/ride';

const repos: SqliteRepository[] = [];
const mem = () => { const r = new SqliteRepository(':memory:'); repos.push(r); return r; };
afterEach(() => repos.splice(0).forEach((r) => r.close()));

const ride: Ride = {
  id: 'r1', workoutId: 'w', workoutName: 'W', startedAt: '2026-11-17T12:00:00.000Z', ftp: 250,
  durationSec: 3, avgPower: 100, maxPower: 120, normalizedPower: 105, intensityFactor: 0.42, tss: 1, avgCadence: 90, distanceKm: 0.1,
  data: { startedAt: '2026-11-17T12:00:00.000Z', power: [90, 100, 120], cadence: [88, 90, 92], speedKmh: [10, 11, 12], target: [100, 100, 100] },
};

describe('backup', () => {
  it('round-trips everything through JSON into a fresh database', async () => {
    const a = mem();
    await a.upsertProfile({ id: 'p', name: 'Alice', ftp: 250, weightKg: 62, shiftStep: 0.03 });
    await a.setActive('p');
    await a.addScheduled('p', '2026-12-01', { id: 'i', workoutId: 'w' });
    await a.addPlan('p', { id: 'pl', planId: 'base-8', startDate: '2026-12-07' }, [{ date: '2026-12-08', item: { id: 'x', workoutId: 'w2' } }]);
    await a.saveCustomWorkout('p', { id: 'c', name: 'Mine', description: '', tags: [], blocks: [{ kind: 'steady', durationSec: 60, power: 0.5 }] });
    await a.saveRide('p', ride);

    const text = JSON.stringify(await makeBackup(a));
    const b = mem();
    await restoreBackup(b, parseBackup(text));

    const sa = await a.load();
    const sb = await b.load();
    expect(sb).toEqual(sa);
    expect((await b.getRide('p', 'r1'))?.data.power).toEqual([90, 100, 120]);
  });

  it('replaces existing data on restore', async () => {
    const a = mem();
    await a.upsertProfile({ id: 'p', name: 'Alice', ftp: 250, weightKg: 62 });
    const backup = parseBackup(JSON.stringify(await makeBackup(a)));
    const b = mem();
    await b.upsertProfile({ id: 'other', name: 'Other', ftp: 100, weightKg: 70 });
    await restoreBackup(b, backup);
    expect((await b.load()).profiles.map((p) => p.id)).toEqual(['p']);
  });

  it('rejects bad files with readable errors', () => {
    expect(() => parseBackup('nope')).toThrow(/not JSON/);
    expect(() => parseBackup('{"format":"other"}')).toThrow(/not a Cadence backup/);
    expect(() => parseBackup('{"format":"cadence-backup","version":99}')).toThrow(/newer version/);
    expect(() => parseBackup('{"format":"cadence-backup","version":1,"snapshot":{"profiles":[]}}')).toThrow(/no riders/);
    expect(() => parseBackup('{"format":"cadence-backup","version":1,"snapshot":{"profiles":[{"id":1}]}}')).toThrow(/damaged/);
  });
});
