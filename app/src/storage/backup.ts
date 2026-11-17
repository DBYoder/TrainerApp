import type { Ride } from '../core/ride';
import type { Repository, Snapshot } from './types';

export const BACKUP_FORMAT = 'cadence-backup';
export const BACKUP_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  snapshot: Snapshot;
  /** Full rides with samples, keyed by profile id. */
  rides: Record<string, Ride[]>;
}

/** Everything the app stores, as one JSON-serialisable object. */
export async function makeBackup(repo: Repository): Promise<Backup> {
  const snapshot = await repo.load();
  const rides: Record<string, Ride[]> = {};
  for (const [pid, summaries] of Object.entries(snapshot.rides)) {
    const full = await Promise.all(summaries.map((s) => repo.getRide(pid, s.id)));
    rides[pid] = full.filter((r): r is Ride => r !== null);
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), snapshot: { ...snapshot, rides: {} }, rides };
}

/** Throws a readable error if the text is not a usable backup. */
export function parseBackup(text: string): Backup {
  let b: Partial<Backup>;
  try {
    b = JSON.parse(text) as Partial<Backup>;
  } catch {
    throw new Error('This is not a valid backup file (not JSON).');
  }
  if (b.format !== BACKUP_FORMAT) throw new Error('This is not a Cadence backup file.');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of Cadence. Update the app first.');
  }
  const s = b.snapshot;
  if (!s || !Array.isArray(s.profiles) || s.profiles.length === 0) throw new Error('The backup contains no riders.');
  for (const p of s.profiles) {
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Number.isFinite(p.ftp) || !Number.isFinite(p.weightKg)) {
      throw new Error('The backup has a damaged rider record.');
    }
  }
  return { ...(b as Backup), snapshot: { ...s, schedule: s.schedule ?? {}, plans: s.plans ?? {}, custom: s.custom ?? {}, rides: {} }, rides: b.rides ?? {} };
}

/** Replace everything in the repository with the backup's contents. */
export async function restoreBackup(repo: Repository, backup: Backup): Promise<void> {
  await repo.importSnapshot(backup.snapshot);
  const known = new Set(backup.snapshot.profiles.map((p) => p.id));
  for (const [pid, rides] of Object.entries(backup.rides)) {
    if (!known.has(pid)) continue;
    for (const r of rides) await repo.saveRide(pid, r);
  }
}
