import { createIpcRepository } from './ipcRepo';
import { LocalStorageRepository } from './localStorageRepo';
import { LEGACY_KEY, parseLegacy } from './legacy';
import type { Repository } from './types';

/** SQLite over IPC inside Electron, localStorage in a plain browser. */
export function createRepository(): Repository {
  return window.cadence?.storage ? createIpcRepository(window.cadence) : new LocalStorageRepository();
}

/**
 * Electron only: on the first run with an empty database, bring over data the
 * browser-based builds saved in localStorage, then set it aside.
 */
export function readLegacyForMigration() {
  if (!window.cadence?.storage) return null;
  try {
    return parseLegacy(localStorage.getItem(LEGACY_KEY));
  } catch {
    return null;
  }
}

export function markLegacyMigrated(): void {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw) {
      localStorage.setItem(`${LEGACY_KEY}.migrated`, raw);
      localStorage.removeItem(LEGACY_KEY);
    }
  } catch {
    /* ignore */
  }
}
