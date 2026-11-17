// End-to-end check of the UI in a plain browser (localStorage storage, simulated trainer).
//   npm run build && NODE_PATH=$(npm root -g) node e2e/browser.cjs
// Needs Playwright (with a Chromium) resolvable via NODE_PATH.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4179;
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('ok  -', msg); };

(async () => {
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-e2e-'));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('dialog', (d) => d.accept());
  try {
    await p.clock.install();
    await p.goto(`http://localhost:${PORT}/`);
    await p.waitForSelector('nav');

    // Plans: apply by finish date, then remove
    await p.click('nav >> text=Plans');
    await p.click('text=Short & Sharp');
    await p.selectOption('select[aria-label="Scheduling mode"]', 'finish');
    const future = new Date(Date.now() + 100 * 864e5).toISOString().slice(0, 10);
    await p.fill('input[aria-label="Event date"]', future);
    await p.click('button.primary:has-text("calendar")');
    await p.waitForSelector('.cal');
    await p.click('nav >> text=Plans');
    assert((await p.locator('.card strong').allTextContents()).includes('Short & Sharp'), 'plan applied by finish date shows as active');
    await p.click('button:has-text("Remove plan")');
    assert((await p.locator('text=None yet.').count()) === 1, 'plan removed');

    // Library: import a .zwo, schedule it, move it
    await p.click('nav >> text=Library');
    const zwo = path.join(tmp, 'x.zwo');
    fs.writeFileSync(zwo, '<workout_file><name>E2E Imported</name><description>d</description><workout><Warmup Duration="300" PowerLow="0.5" PowerHigh="0.7"/><SteadyState Duration="600" Power="0.9"/></workout></workout_file>');
    await p.setInputFiles('input[type=file]', zwo);
    await p.waitForSelector('text=Imported 1 of 1');
    assert((await p.locator('.list-item strong').first().textContent()) === 'E2E Imported', 'imported workout appears under My workouts');
    await p.click('.detail button.primary:has-text("Schedule")');
    await p.click('nav >> text=Calendar');
    const target = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    await p.fill('input[aria-label="Move to date"]', target);
    await p.waitForTimeout(200);
    assert((await p.locator('.cal-day.sel .chip').count()) === 1, 'workout moved to the new day');

    // Ride 95 s on the simulated trainer, save, check history
    await p.click('nav >> text=Calendar');
    await p.click('.cal-day.sel');
    await p.click('.detail button.primary:has-text("Ride")');
    await p.click('button:has-text("Start")');
    await p.clock.runFor(95000);
    await p.click('button:has-text("End ride")');
    assert((await p.locator('h1').textContent()) === 'Ride complete', 'ride finished with a summary');
    await p.click('button:has-text("Save ride")');
    await p.click('nav >> text=History');
    await p.waitForSelector('.detail svg.chart');
    assert((await p.locator('.list-item').count()) === 1, 'ride saved to history');
    assert((await p.locator('svg[aria-label="Fitness, fatigue and form"]').count()) === 1, 'fitness chart rendered');

    // Rider settings, zones, backup round trip
    await p.click('nav >> text=Riders');
    await p.fill('input[aria-label="Rider name"]', 'Alice');
    await p.locator('summary:has-text("Power zones")').click();
    assert((await p.locator('text=VO2 max').count()) === 1, 'zones table shows');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button:has-text("Export backup")')]);
    const backupFile = path.join(tmp, 'backup.json');
    await dl.saveAs(backupFile);
    await p.fill('input[aria-label="Rider name"]', 'Changed');
    await p.setInputFiles('label.file-btn:has-text("Restore") input', backupFile);
    await p.waitForSelector('text=Backup restored.');
    await p.click('nav >> text=Riders');
    assert((await p.inputValue('input[aria-label="Rider name"]')) === 'Alice', 'restore brought back the saved rider name');
    await p.click('nav >> text=History');
    assert((await p.locator('.list-item').count()) === 1, 'restore brought back the ride');

    assert(errors.length === 0, 'no console or page errors: ' + JSON.stringify(errors));
    console.log('E2E PASSED');
  } catch (e) {
    console.error('E2E FAILED:', e.message, errors.length ? JSON.stringify(errors) : '');
    await p.screenshot({ path: path.join(tmp, 'failure.png') }).catch(() => {});
    console.error('screenshot:', path.join(tmp, 'failure.png'));
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.kill();
  }
})();
