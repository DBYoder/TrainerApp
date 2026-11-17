import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, SqliteRepository } from './sqlite';
import type { Snapshot } from './types';
import type { Workout } from '../core/workout';
import type { Ride } from '../core/ride';

const open: SqliteRepository[] = [];
const mem = () => { const r = new SqliteRepository(':memory:'); open.push(r); return r; };
afterEach(() => { open.splice(0).forEach((r) => { try { r.close(); } catch { /* already closed */ } }); });

const rider = { id: 'a', name: 'Alice', ftp: 250, weightKg: 62.5 };
const workout: Workout = { id: 'c-1', name: 'Mine', description: '', tags: ['x'], blocks: [{ kind: 'steady', durationSec: 600, power: 0.7 }] };

describe('SqliteRepository', () => {
  it('starts empty at the latest schema version', async () => {
    const r = mem();
    expect(r.schemaVersion).toBe(3);
    expect(await r.load()).toEqual({ profiles: [], activeId: '', schedule: {}, plans: {}, custom: {}, rides: {} });
  });

  it('round-trips profiles, active profile and scheduling in order', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.upsertProfile({ id: 'b', name: 'Bob', ftp: 300, weightKg: 80 });
    await r.setActive('b');
    await r.addScheduled('a', '2026-12-01', { id: 'i1', workoutId: 'w1' });
    await r.addScheduled('a', '2026-12-01', { id: 'i2', workoutId: 'w2' });
    await r.upsertProfile({ ...rider, ftp: 255 });
    const s = await r.load();
    expect(s.profiles.map((p) => [p.id, p.ftp])).toEqual([['a', 255], ['b', 300]]);
    expect(s.profiles.map((p) => p.shiftStep)).toEqual([0.02, 0.02]);
    await r.upsertProfile({ ...rider, shiftStep: 0.05 });
    expect((await r.load()).profiles[0].shiftStep).toBe(0.05);
    expect(s.profiles[0].weightKg).toBe(62.5);
    expect(s.activeId).toBe('b');
    expect(s.schedule.a['2026-12-01'].map((i) => i.id)).toEqual(['i1', 'i2']);
    await r.moveScheduled('a', 'i2', '2026-12-05');
    await r.moveScheduled('b', 'i1', '2099-01-01'); // another rider's id: no effect
    let moved = await r.load();
    expect(moved.schedule.a['2026-12-01'].map((i) => i.id)).toEqual(['i1']);
    expect(moved.schedule.a['2026-12-05'].map((i) => i.id)).toEqual(['i2']);
    await r.moveScheduled('a', 'i2', '2026-12-01');
    await r.removeScheduled('a', 'i1');
    moved = await r.load();
    expect(moved.schedule.a['2026-12-01'].map((i) => i.id)).toEqual(['i2']);
    expect(moved.schedule.a['2026-12-05']).toBeUndefined();
  });

  it('falls back to the first profile when the active one is missing', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.setActive('ghost');
    expect((await r.load()).activeId).toBe('a');
  });

  it('adds and removes plans with their scheduled items', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.addScheduled('a', '2026-12-01', { id: 'solo', workoutId: 'w0' });
    await r.addPlan('a', { id: 'inst', planId: 'base-8', startDate: '2026-12-07' }, [
      { date: '2026-12-08', item: { id: 'p1', workoutId: 'w1' } },
      { date: '2026-12-10', item: { id: 'p2', workoutId: 'w2' } },
    ]);
    let s = await r.load();
    expect(s.plans.a).toEqual([{ id: 'inst', planId: 'base-8', startDate: '2026-12-07' }]);
    expect(s.schedule.a['2026-12-08'][0]).toEqual({ id: 'p1', workoutId: 'w1', planInstanceId: 'inst' });
    await r.removePlan('a', 'inst');
    s = await r.load();
    expect(s.plans.a).toBeUndefined();
    expect(Object.keys(s.schedule.a)).toEqual(['2026-12-01']);
  });

  it('rolls back a plan whose items fail to insert', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.addScheduled('a', '2026-12-01', { id: 'dup', workoutId: 'w' });
    await expect(
      r.addPlan('a', { id: 'inst', planId: 'p', startDate: '2026-12-07' }, [
        { date: '2026-12-08', item: { id: 'ok', workoutId: 'w' } },
        { date: '2026-12-09', item: { id: 'dup', workoutId: 'w' } }, // primary key clash
      ]),
    ).rejects.toThrow();
    const s = await r.load();
    expect(s.plans.a).toBeUndefined();
    expect(Object.keys(s.schedule.a)).toEqual(['2026-12-01']);
  });

  it('cascades profile deletion and keeps other riders intact', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.upsertProfile({ id: 'b', name: 'Bob', ftp: 300, weightKg: 80 });
    for (const id of ['a', 'b']) {
      await r.addScheduled(id, '2026-12-01', { id: `s-${id}`, workoutId: 'w' });
      await r.saveCustomWorkout(id, { ...workout, id: `c-${id}` });
      await r.addPlan(id, { id: `pl-${id}`, planId: 'p', startDate: '2026-12-07' }, []);
    }
    await r.deleteProfile('a');
    const s = await r.load();
    expect(s.profiles.map((p) => p.id)).toEqual(['b']);
    expect(Object.keys(s.schedule)).toEqual(['b']);
    expect(Object.keys(s.custom)).toEqual(['b']);
    expect(Object.keys(s.plans)).toEqual(['b']);
  });

  it('upserts custom workouts and does not let another rider overwrite them', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.upsertProfile({ id: 'b', name: 'Bob', ftp: 300, weightKg: 80 });
    await r.saveCustomWorkout('a', workout);
    await r.saveCustomWorkout('a', { ...workout, name: 'Renamed' });
    await r.saveCustomWorkout('b', { ...workout, name: 'Hijack' });
    const s = await r.load();
    expect(s.custom.a).toHaveLength(1);
    expect(s.custom.a[0].name).toBe('Renamed');
    expect(s.custom.b).toBeUndefined();
    await r.deleteCustomWorkout('a', 'c-1');
    expect((await r.load()).custom.a).toBeUndefined();
  });

  it('imports a snapshot, replacing existing data, skipping orphans', async () => {
    const r = mem();
    await r.upsertProfile({ id: 'old', name: 'Old', ftp: 100, weightKg: 70 });
    const snap: Snapshot = {
      profiles: [rider],
      activeId: 'a',
      schedule: { a: { '2026-12-01': [{ id: 'i', workoutId: 'w' }] }, ghost: { '2026-12-01': [{ id: 'g', workoutId: 'w' }] } },
      plans: { a: [{ id: 'pi', planId: 'p', startDate: '2026-12-07' }] },
      custom: { a: [workout] },
      rides: {},
    };
    await r.importSnapshot(snap);
    const s = await r.load();
    expect(s.profiles.map((p) => p.id)).toEqual(['a']);
    expect(s.schedule.ghost).toBeUndefined();
    expect(s.activeId).toBe('a');
    expect(s.custom.a[0].id).toBe('c-1');
  });

  it('stores rides, lists summaries newest first, and fetches full data', async () => {
    const r = mem();
    await r.upsertProfile(rider);
    await r.upsertProfile({ id: 'b', name: 'Bob', ftp: 300, weightKg: 80 });
    const mk = (id: string, startedAt: string): Ride => ({
      id, workoutId: 'w', workoutName: 'W', startedAt, ftp: 250, scheduledItemId: 'i1',
      durationSec: 3, avgPower: 100, maxPower: 120, normalizedPower: 105, intensityFactor: 0.42, tss: 1, avgCadence: 90, distanceKm: 0.1,
      data: { startedAt, power: [90, 100, 120], cadence: [88, 90, 92], speedKmh: [10, 11, 12], target: [100, 100, 100] },
    });
    await r.saveRide('a', mk('old', '2026-11-01T10:00:00.000Z'));
    await r.saveRide('a', mk('new', '2026-11-02T10:00:00.000Z'));
    await r.saveRide('b', { ...mk('old', '2026-11-01T10:00:00.000Z'), workoutName: 'Hijack' }); // id clash with another rider
    const s = await r.load();
    expect(s.rides.a.map((x) => x.id)).toEqual(['new', 'old']);
    expect('data' in s.rides.a[0]).toBe(false);
    expect((await r.getRide('a', 'old'))?.workoutName).toBe('W');
    expect((await r.getRide('a', 'old'))?.data.power).toEqual([90, 100, 120]);
    expect(await r.getRide('b', 'new')).toBeNull();
    await r.deleteRide('a', 'old');
    expect((await r.load()).rides.a.map((x) => x.id)).toEqual(['new']);
    await r.deleteProfile('a');
    expect((await r.load()).rides.a).toBeUndefined();
  });

  it('upgrades an existing v2 database in place without losing data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-test-'));
    try {
      const file = join(dir, 'old.db');
      const old = new DatabaseSync(file);
      old.exec('PRAGMA foreign_keys = ON');
      old.exec(MIGRATIONS[0]);
      old.exec(MIGRATIONS[1]);
      old.exec('PRAGMA user_version = 2');
      old.prepare('INSERT INTO profiles (id, name, ftp, weight_kg) VALUES (?, ?, ?, ?)').run('a', 'Alice', 250, 62.5);
      old.prepare('INSERT INTO scheduled (id, profile_id, date, workout_id) VALUES (?, ?, ?, ?)').run('i', 'a', '2026-12-01', 'w');
      old.close();
      const r = new SqliteRepository(file);
      open.push(r);
      expect(r.schemaVersion).toBe(3);
      const s = await r.load();
      expect(s.profiles).toEqual([{ id: 'a', name: 'Alice', ftp: 250, weightKg: 62.5, shiftStep: 0.02 }]);
      expect(s.schedule.a['2026-12-01']).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists to a file, reopens, and refuses a newer schema', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-test-'));
    try {
      const file = join(dir, 'c.db');
      const r1 = new SqliteRepository(file);
      await r1.upsertProfile(rider);
      r1.close();
      const r2 = new SqliteRepository(file);
      open.push(r2);
      expect((await r2.load()).profiles).toHaveLength(1);
      (r2 as unknown as { db: { exec(s: string): void } }).db.exec('PRAGMA user_version = 99');
      r2.close();
      expect(() => new SqliteRepository(file)).toThrow(/newer than this app/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
