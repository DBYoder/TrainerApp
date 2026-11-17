import { app, BrowserWindow, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { SqliteRepository } from '../src/storage/sqlite';
import { REPOSITORY_METHODS } from '../src/storage/types';

type Endpoint = { url: string; backend: string } | { error: string };

let deviceProc: ChildProcess | null = null;
let endpointPromise: Promise<Endpoint> | null = null;

/** How to launch the Python device service: env override, packaged exe, or dev checkout. */
function deviceCommand(token: string): { cmd: string; args: string[]; cwd?: string; backend: string } {
  const backend = process.env.CADENCE_DEVICE_BACKEND ?? (app.isPackaged ? 'ble' : 'sim');
  const tail = ['--token', token, '--backend', backend];
  // Simple form used by the test package launchers: a Python interpreter plus the device/ folder.
  if (process.env.CADENCE_DEVICE_PYTHON) {
    return {
      cmd: process.env.CADENCE_DEVICE_PYTHON,
      args: ['-m', 'cadence_device.service', ...tail],
      cwd: process.env.CADENCE_DEVICE_DIR,
      backend,
    };
  }
  if (process.env.CADENCE_DEVICE_CMD) {
    const [cmd, ...rest] = JSON.parse(process.env.CADENCE_DEVICE_CMD) as string[];
    return { cmd, args: [...rest, ...tail], cwd: process.env.CADENCE_DEVICE_CWD, backend };
  }
  const packaged = join(process.resourcesPath ?? '', 'device', process.platform === 'win32' ? 'cadence-device.exe' : 'cadence-device');
  if (app.isPackaged && existsSync(packaged)) return { cmd: packaged, args: tail, backend };
  const cwd = join(__dirname, '..', '..', 'device');
  return process.platform === 'win32'
    ? { cmd: 'py', args: ['-3', '-m', 'cadence_device.service', ...tail], cwd, backend }
    : { cmd: 'python3', args: ['-m', 'cadence_device.service', ...tail], cwd, backend };
}

/** Start the device service on first use; the port is announced on its stdout. */
function ensureDeviceService(): Promise<Endpoint> {
  endpointPromise ??= new Promise<Endpoint>((resolve) => {
    const token = randomBytes(24).toString('hex');
    const { cmd, args, cwd, backend } = deviceCommand(token);
    let settled = false;
    const done = (e: Endpoint) => { if (!settled) { settled = true; resolve(e); } };
    let proc: ChildProcess;
    try {
      proc = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      return done({ error: `could not start ${cmd}: ${String(e)}` });
    }
    deviceProc = proc;
    log(`device service: starting ${cmd} ${args.filter((a) => a !== token).join(' ')} (cwd ${cwd ?? '-'})`);
    let buf = '';
    let stderr = '';
    proc.stdout!.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      for (const line of buf.split('\n')) {
        try {
          const msg = JSON.parse(line) as { listening?: number };
          if (msg.listening) done({ url: `ws://127.0.0.1:${msg.listening}/?token=${token}`, backend });
        } catch { /* not a JSON line */ }
      }
    });
    proc.stderr!.on('data', (c: Buffer) => {
      stderr = (stderr + c.toString()).slice(-2000);
      log(`device service stderr: ${c.toString().trimEnd()}`);
    });
    proc.on('error', (e) => {
      log(`device service spawn error: ${e.message}`);
      done({ error: `could not start ${cmd}: ${e.message}` });
    });
    proc.on('exit', (code) => {
      log(`device service exited with code ${code}`);
      deviceProc = null;
      endpointPromise = null; // allow a retry
      done({ error: `device service exited (code ${code}). ${stderr.trim().split('\n').slice(-3).join(' ')}` });
    });
    setTimeout(() => done({ error: 'device service did not start within 15 s' }), 15_000);
  });
  return endpointPromise;
}

function stopDeviceService(): void {
  deviceProc?.kill();
  deviceProc = null;
  endpointPromise = null;
}

/** Append to cadence.log in the user-data folder; it is what to send back when something goes wrong. */
function log(line: string): void {
  try {
    const dir = app.getPath('userData');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'cadence.log');
    if (existsSync(file) && statSync(file).size > 2_000_000) truncateSync(file, 0);
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* logging must never break the app */
  }
}

process.on('uncaughtException', (e) => log(`uncaughtException: ${e.stack ?? e}`));
process.on('unhandledRejection', (e) => log(`unhandledRejection: ${String(e)}`));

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
    log(`Cadence starting (packaged=${app.isPackaged}, userData=${app.getPath('userData')})`);
    repo = openDatabase();
    const allowed = new Set<string>(REPOSITORY_METHODS);
    ipcMain.handle('storage', async (_event, method: string, args: unknown[]) => {
      if (!allowed.has(method) || !Array.isArray(args)) throw new Error(`unknown storage method: ${String(method)}`);
      const fn = (repo as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
      return fn.apply(repo, args);
    });
    ipcMain.handle('device:endpoint', () => ensureDeviceService());
    createWindow();
  });

  app.on('before-quit', stopDeviceService);

  app.on('window-all-closed', () => {
    repo?.close();
    repo = null;
    if (process.platform !== 'darwin') app.quit();
  });
}
