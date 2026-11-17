/**
 * SQLite repository using Node's built-in `node:sqlite` (no native addon to
 * rebuild for Electron/Windows). Runs in the Electron main process and in tests.
 */
import { DatabaseSync } from 'node:sqlite';
import type { Ride, RideData, RideSummary } from '../core/ride';
import type { Workout } from '../core/workout';
import type { DatedItem, PlanInstance, Profile, Repository, ScheduledItem, Snapshot } from './types';

/** Ordered migrations. Index + 1 is the schema version stored in PRAGMA user_version. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ftp INTEGER NOT NULL,
    weight_kg REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE custom_workouts (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    data TEXT NOT NULL
  );
  CREATE INDEX custom_workouts_profile ON custom_workouts(profile_id);
  CREATE TABLE plan_instances (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL,
    start_date TEXT NOT NULL
  );
  CREATE TABLE scheduled (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    workout_id TEXT NOT NULL,
    plan_instance_id TEXT REFERENCES plan_instances(id) ON DELETE CASCADE
  );
  CREATE INDEX scheduled_profile_date ON scheduled(profile_id, date);
  `,
  `
  CREATE TABLE rides (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    workout_id TEXT NOT NULL,
    workout_name TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ftp INTEGER NOT NULL,
    scheduled_item_id TEXT,
    summary TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX rides_profile_started ON rides(profile_id, started_at);
  `,
  `
  ALTER TABLE profiles ADD COLUMN shift_step REAL NOT NULL DEFAULT 0.02;
  `,
];

export class SqliteRepository implements Repository {
  private db: DatabaseSync;

  /** @param path file path, or ':memory:' */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON');
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL');
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  get schemaVersion(): number {
    return (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  }

  private migrate(): void {
    const current = this.schemaVersion;
    if (current > MIGRATIONS.length) {
      throw new Error(`database schema v${current} is newer than this app (v${MIGRATIONS.length})`);
    }
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  async load(): Promise<Snapshot> {
    const s: Snapshot = { profiles: [], activeId: '', schedule: {}, plans: {}, custom: {}, rides: {} };
    for (const r of this.db.prepare('SELECT id, name, ftp, weight_kg, shift_step FROM profiles ORDER BY created_at, rowid').all() as Array<{
      id: string; name: string; ftp: number; weight_kg: number; shift_step: number;
    }>) {
      s.profiles.push({ id: r.id, name: r.name, ftp: r.ftp, weightKg: r.weight_kg, shiftStep: r.shift_step });
    }
    const active = this.db.prepare("SELECT value FROM kv WHERE key = 'active_profile'").get() as { value: string } | undefined;
    s.activeId = active && s.profiles.some((p) => p.id === active.value) ? active.value : (s.profiles[0]?.id ?? '');

    for (const r of this.db.prepare('SELECT id, profile_id, date, workout_id, plan_instance_id FROM scheduled ORDER BY rowid').all() as Array<{
      id: string; profile_id: string; date: string; workout_id: string; plan_instance_id: string | null;
    }>) {
      const item: ScheduledItem = { id: r.id, workoutId: r.workout_id };
      if (r.plan_instance_id) item.planInstanceId = r.plan_instance_id;
      ((s.schedule[r.profile_id] ??= {})[r.date] ??= []).push(item);
    }
    for (const r of this.db.prepare('SELECT id, profile_id, plan_id, start_date FROM plan_instances ORDER BY rowid').all() as Array<{
      id: string; profile_id: string; plan_id: string; start_date: string;
    }>) {
      (s.plans[r.profile_id] ??= []).push({ id: r.id, planId: r.plan_id, startDate: r.start_date });
    }
    for (const r of this.db.prepare('SELECT profile_id, data FROM custom_workouts ORDER BY rowid').all() as Array<{
      profile_id: string; data: string;
    }>) {
      (s.custom[r.profile_id] ??= []).push(JSON.parse(r.data) as Workout);
    }
    for (const r of this.db.prepare('SELECT profile_id, summary FROM rides ORDER BY started_at DESC, rowid DESC').all() as Array<{
      profile_id: string; summary: string;
    }>) {
      (s.rides[r.profile_id] ??= []).push(JSON.parse(r.summary) as RideSummary);
    }
    return s;
  }

  async upsertProfile(p: Profile): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO profiles (id, name, ftp, weight_kg, shift_step) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, ftp = excluded.ftp, weight_kg = excluded.weight_kg, shift_step = excluded.shift_step`,
      )
      .run(p.id, p.name, Math.round(p.ftp), p.weightKg, p.shiftStep ?? 0.02);
  }

  async deleteProfile(id: string): Promise<void> {
    this.tx(() => {
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
    });
  }

  async setActive(id: string): Promise<void> {
    this.db.prepare("INSERT INTO kv (key, value) VALUES ('active_profile', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(id);
  }

  async addScheduled(profileId: string, date: string, item: ScheduledItem): Promise<void> {
    this.insertScheduled(profileId, date, item);
  }

  private insertScheduled(profileId: string, date: string, item: ScheduledItem): void {
    this.db
      .prepare('INSERT INTO scheduled (id, profile_id, date, workout_id, plan_instance_id) VALUES (?, ?, ?, ?, ?)')
      .run(item.id, profileId, date, item.workoutId, item.planInstanceId ?? null);
  }

  async removeScheduled(profileId: string, itemId: string): Promise<void> {
    this.db.prepare('DELETE FROM scheduled WHERE id = ? AND profile_id = ?').run(itemId, profileId);
  }

  async moveScheduled(profileId: string, itemId: string, date: string): Promise<void> {
    this.db.prepare('UPDATE scheduled SET date = ? WHERE id = ? AND profile_id = ?').run(date, itemId, profileId);
  }

  async addPlan(profileId: string, instance: PlanInstance, items: DatedItem[]): Promise<void> {
    this.tx(() => {
      this.db
        .prepare('INSERT INTO plan_instances (id, profile_id, plan_id, start_date) VALUES (?, ?, ?, ?)')
        .run(instance.id, profileId, instance.planId, instance.startDate);
      for (const { date, item } of items) this.insertScheduled(profileId, date, { ...item, planInstanceId: instance.id });
    });
  }

  async removePlan(profileId: string, instanceId: string): Promise<void> {
    // scheduled rows go with it via ON DELETE CASCADE
    this.db.prepare('DELETE FROM plan_instances WHERE id = ? AND profile_id = ?').run(instanceId, profileId);
  }

  async saveCustomWorkout(profileId: string, w: Workout): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO custom_workouts (id, profile_id, data) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data WHERE profile_id = excluded.profile_id`,
      )
      .run(w.id, profileId, JSON.stringify(w));
  }

  async deleteCustomWorkout(profileId: string, workoutId: string): Promise<void> {
    this.db.prepare('DELETE FROM custom_workouts WHERE id = ? AND profile_id = ?').run(workoutId, profileId);
  }

  async saveRide(profileId: string, ride: Ride): Promise<void> {
    const { data, ...summary } = ride;
    this.db
      .prepare(
        `INSERT INTO rides (id, profile_id, workout_id, workout_name, started_at, ftp, scheduled_item_id, summary, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET summary = excluded.summary, data = excluded.data WHERE profile_id = excluded.profile_id`,
      )
      .run(ride.id, profileId, ride.workoutId, ride.workoutName, ride.startedAt, Math.round(ride.ftp), ride.scheduledItemId ?? null, JSON.stringify(summary), JSON.stringify(data));
  }

  async getRide(profileId: string, rideId: string): Promise<Ride | null> {
    const r = this.db.prepare('SELECT summary, data FROM rides WHERE id = ? AND profile_id = ?').get(rideId, profileId) as
      | { summary: string; data: string }
      | undefined;
    return r ? { ...(JSON.parse(r.summary) as RideSummary), data: JSON.parse(r.data) as RideData } : null;
  }

  async deleteRide(profileId: string, rideId: string): Promise<void> {
    this.db.prepare('DELETE FROM rides WHERE id = ? AND profile_id = ?').run(rideId, profileId);
  }

  async importSnapshot(s: Snapshot): Promise<void> {
    this.tx(() => {
      for (const t of ['rides', 'scheduled', 'plan_instances', 'custom_workouts', 'profiles', 'kv']) this.db.exec(`DELETE FROM ${t}`);
      for (const p of s.profiles) {
        this.db.prepare('INSERT INTO profiles (id, name, ftp, weight_kg, shift_step) VALUES (?, ?, ?, ?, ?)').run(p.id, p.name, Math.round(p.ftp), p.weightKg, p.shiftStep ?? 0.02);
      }
      const ids = new Set(s.profiles.map((p) => p.id));
      for (const [pid, list] of Object.entries(s.plans)) {
        if (!ids.has(pid)) continue;
        for (const i of list) this.db.prepare('INSERT INTO plan_instances (id, profile_id, plan_id, start_date) VALUES (?, ?, ?, ?)').run(i.id, pid, i.planId, i.startDate);
      }
      for (const [pid, days] of Object.entries(s.schedule)) {
        if (!ids.has(pid)) continue;
        for (const [date, items] of Object.entries(days)) for (const item of items) this.insertScheduled(pid, date, item);
      }
      for (const [pid, list] of Object.entries(s.custom)) {
        if (!ids.has(pid)) continue;
        for (const w of list) this.db.prepare('INSERT INTO custom_workouts (id, profile_id, data) VALUES (?, ?, ?)').run(w.id, pid, JSON.stringify(w));
      }
      if (s.activeId && ids.has(s.activeId)) {
        this.db.prepare("INSERT INTO kv (key, value) VALUES ('active_profile', ?)").run(s.activeId);
      }
    });
  }
}
