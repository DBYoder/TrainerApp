import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { SqliteRepository } from '../src/storage/sqlite';
import { REPOSITORY_METHODS } from '../src/storage/types';

// The Python device service will be started from here later.

let repo: SqliteRepository | null = null;
let win: BrowserWindow | null = null;

function openDatabase(): SqliteRepository {
  const file = process.env.CADENCE_DB ?? join(app.getPath('userData'), 'cadence.db');
  return new SqliteRepository(file);
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: 'Cadence',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const devUrl = process.env.CADENCE_DEV_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '..', 'dist', 'index.html'));
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    repo = openDatabase();
    const allowed = new Set<string>(REPOSITORY_METHODS);
    ipcMain.handle('storage', async (_event, method: string, args: unknown[]) => {
      if (!allowed.has(method) || !Array.isArray(args)) throw new Error(`unknown storage method: ${String(method)}`);
      const fn = (repo as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
      return fn.apply(repo, args);
    });
    createWindow();
  });

  app.on('window-all-closed', () => {
    repo?.close();
    repo = null;
    if (process.platform !== 'darwin') app.quit();
  });
}
