// End-to-end check in real Electron: SQLite persistence across restarts, and the device
// service (simulated backend) driving a ride. Needs a display (xvfb-run on Linux CI).
//   npm run build && npm run build:electron && NODE_PATH=$(npm root -g) xvfb-run -a node e2e/electron.cjs
const { _electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const appDir = path.join(__dirname, '..');
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('ok  -', msg); };

async function launch(db) {
  const app = await _electron.launch({
    executablePath: require(path.join(appDir, 'node_modules', 'electron')),
    args: ['--no-sandbox', appDir],
    env: { ...process.env, CADENCE_DB: db, CADENCE_DEVICE_BACKEND: 'sim' },
  });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e)));
  win.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  win.on('dialog', (d) => d.accept());
  await win.waitForSelector('nav');
  return { app, win, errors };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-e2e-'));
  const db = path.join(tmp, 'cadence.db');
  let { app, win, errors } = await launch(db);
  try {
    assert(await win.evaluate(() => !!window.cadence?.storage), 'IPC storage bridge present');

    await win.click('nav >> text=Riders');
    await win.fill('input[aria-label="Rider name"]', 'Alice');
    await win.fill('.card:has(h2:has-text("Add rider")) input[placeholder="Name"]', 'Bob');
    await win.click('.card:has(h2:has-text("Add rider")) button:has-text("Add")');
    await win.click('nav >> text=Plans');
    await win.click('text=Base Builder');
    await win.click('button.primary:has-text("calendar")');
    await win.waitForSelector('.cal');
    assert((await win.locator('.chip').count()) > 0, 'plan scheduled for Bob');
    await app.close();

    ({ app, win, errors } = await launch(db));
    const opts = await win.locator('select[aria-label="Active rider"] option').allTextContents();
    assert(opts.join() === 'Alice,Bob', 'both riders survived a restart');
    assert((await win.locator('select[aria-label="Active rider"] option:checked').textContent()) === 'Bob', 'active rider survived a restart');
    assert((await win.locator('.chip').count()) > 0, 'schedule survived a restart');
    await win.selectOption('select[aria-label="Active rider"]', { label: 'Alice' });
    assert((await win.locator('.chip').count()) === 0, "Alice's calendar is separate from Bob's");

    // Device service (simulated): scan, connect, ride, shift
    await win.click('nav >> text=Library');
    await win.click('.detail button.primary:has-text("Schedule")');
    await win.click('nav >> text=Calendar');
    await win.click('.detail button.primary:has-text("Ride")');
    await win.selectOption('select[aria-label="Trainer source"]', 'device');
    await win.waitForSelector('text=/Devices \\(sim\\)/', { timeout: 20000 });
    await win.click('button:has-text("Scan")');
    await win.waitForSelector('option[value=sim-kickr]', { state: 'attached' });
    await win.click('button.primary:has-text("Connect")');
    await win.waitForSelector('text=/Trainer: Connected/');
    await win.click('button.primary:has-text("Start")');
    await win.waitForTimeout(5000);
    const power = Number(await win.locator('.stat:has-text("Power") .value').nth(0).textContent());
    assert(power > 20, `trainer power follows the ERG target (${power} W)`);
    await win.click('button:has-text("Shift +")');
    await win.waitForTimeout(400);
    const offset = (await win.locator('.stat:has-text("Shift offset") .value').textContent()).trim();
    assert(offset === '+2', 'a shift event from the service changes the target offset');
    // Dropping the trainer mid-ride pauses the ride and says so
    await win.click('button:has-text("Disconnect")');
    await win.waitForSelector('text=/Trainer disconnected, so the ride is paused/');
    assert((await win.locator('button.primary:has-text("Resume")').count()) === 1, 'ride is paused after the trainer drops');
    assert(errors.length === 0, 'no console or page errors: ' + JSON.stringify(errors));
    console.log('ELECTRON E2E PASSED');
  } catch (e) {
    console.error('ELECTRON E2E FAILED:', e.message, errors.length ? JSON.stringify(errors) : '');
    process.exitCode = 1;
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
