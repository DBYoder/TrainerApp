import { REPOSITORY_METHODS } from './types';
import type { Repository } from './types';

/** What the Electron preload script exposes on `window.cadence`. */
export interface CadenceBridge {
  storage: { call(method: string, ...args: unknown[]): Promise<unknown> };
  device?: { endpoint(): Promise<{ url: string; backend: string } | { error: string }> };
}

declare global {
  interface Window {
    cadence?: CadenceBridge;
  }
}

/** Repository that forwards every call to the SQLite database in the main process. */
export function createIpcRepository(bridge: CadenceBridge): Repository {
  const repo: Record<string, unknown> = {};
  for (const m of REPOSITORY_METHODS) repo[m] = (...args: unknown[]) => bridge.storage.call(m, ...args);
  return repo as unknown as Repository;
}
