import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = new URL('../test-results/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const failures = [];
const results = [];
const pageErrors = [];
const baseUrl = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';

async function openPage() {
  const context = await browser.newContext({ viewport: { width: 1240, height: 1000 }, acceptDownloads: true });
  await context.addInitScript(() => localStorage.setItem('focus-lab.tour', 'seen'));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.clock.install();
  await page.goto(baseUrl + '/#training');
  await page.locator('#start-button').waitFor();
  return { context, page };
}

async function backup(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1') || '{"sessions":[]}'));
}

async function record(page, ready = () => true) {
  // Persistence uses browser locks. Poll on the test runner's real clock while
  // the page's virtual clock stays at the phase being inspected.
  const deadline = Date.now() + 5000;
  do {
    const snapshot = (await backup(page)).sessions.at(-1);
    if (snapshot && ready(snapshot)) return snapshot;
    await wait(20);
  } while (Date.now() < deadline);
  assert.fail('Timed out waiting for the expected saved session state: ' + ready);
}

const current = session => session.trials.at(-1);
const answered = session => session.trials.filter(trial => trial.valid === true && typeof trial.correct === 'boolean');

async function shot(page, name) {
  await page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), fullPage: true });
}

async function calibrate(page) {
  await page.locator('#open-calibration').click();
  await page.locator('#viewing-distance').fill('50');
  await page.locator('#save-calibration').click();
  await page.locator('#calibration-dialog').waitFor({ state: 'hidden' });
  assert.ok((await backup(page)).calibration?.id);
}

async function begin(page, mode = 'practice') {
  await page.locator('#training-mode').selectOption(mode);
  if (mode === 'assessment') {
    await calibrate(page);
    await page.locator('#distance-confirm').check();
  } else {
    await page.locator('#targets').selectOption('2');
    await page.locator('#trials').selectOption('5');
    await page.locator('#trackingSeconds').selectOption('5');
  }
  // Read the controls synchronously after the click handler reaches its first
  // await, so this checks the preflight interval rather than the running state.
  const locks = await page.evaluate(() => {
    document.querySelector('#start-button').click();
    return ['#training-mode', '#targets', '#trials', '#trackingSeconds', '#speed'].map(selector => document.querySelector(selector).disabled);
  });
  assert.ok(locks.every(Boolean), 'mode and settings must lock during preflight');
  await page.getByRole('button', { name: 'Checking the display…' }).waitFor();
  await page.clock.runFor(650);
  const started = await record(page);
  assert.equal(started.mode, mode);
  assert.equal(started.summary.pendingTrials, 1);
  assert.equal(started.summary.invalidTrials, 0);
  return started;
}

async function resumeAndCheck(page, prior, invalidCount) {
  const old = current(prior);
  await page.locator('#resume-button').click();
  await page.clock.runFor(40);
  const next = await record(page, session => session.trials.length > prior.trials.length);
  assert.notEqual(current(next).seed, old.seed, 'restart must randomize motion');
  assert.equal(current(next).speed, old.speed, 'invalid trial must not change difficulty');
  assert.equal(next.quality.invalidTrials, invalidCount);
  assert.equal(next.summary.invalidTrials, invalidCount);
  assert.equal(next.summary.pendingTrials, 1);
  return next;
}

async function submitTargets(page, attempt) {
  const snapshot = await record(page, session => (!attempt || session.trials.length === attempt) && current(session).phases.at(-1)?.phase === 'recall');
  assert.equal(current(snapshot).phases.at(-1).phase, 'recall');
  for (const id of current(snapshot).targets) await page.locator(`#main-content [data-ball="${id}"]`).click();
  await page.locator('#submit-button').click();
}

async function finishPartial(page) {
  await page.locator('#quit-button').click();
  await page.locator('#confirm-leave').click();
  return record(page, session => session.status === 'partial');
}

async function scenario(name, check) {
  const { context, page } = await openPage();
  try {
    await check(page);
    results.push(name);
    console.log(JSON.stringify({ scenario: name, passed: true }));
  } catch (error) {
    failures.push({ scenario: name, message: error.message });
    await shot(page, 'edge-failed-' + name).catch(() => {});
    console.error(JSON.stringify({ scenario: name, passed: false, message: error.message }));
  } finally { await context.close(); }
}

try {
  await scenario('earlier-record-display-and-backup', async page => {
    const unfinished = [
      ...['aborted', 'cancelled', 'incomplete', 'interrupted'].map(status => ({ id: status, status })),
      { id: 'flagged-active', active: true }, { id: 'current-checkpoint' }
    ];
    const sessions = [
      { id: 'summary-only', summary: { score: 0.731, totalTrials: 20 }, note: 'Day 2: speed < 1 & steady' },
      ...unfinished.map(record => ({ ...record, summary: { score: 1.23, totalTrials: 10 } })),
      {
        id: 'incomplete-metadata', mode: 'assessment',
        summary: { score: null, totalTrials: 1, accuracy: 'unavailable', invalidTrials: 'unknown', reversalCount: 'unknown', boundaryHits: 'unknown' },
        settings: { targets: 'unavailable', trackingSeconds: '8' },
        environment: { geometry: { width: 'unknown', height: 900 } },
        calibration: { viewingDistanceCm: 'not recorded' },
        trials: [null, { correct: true, speed: 0.8, hits: 'unknown', targetCount: 4 }, { correct: true, status: 'invalid', speed: 0.8 }]
      }
    ];
    await page.evaluate(records => localStorage.setItem('focus-tracker.v1', JSON.stringify({ version: 1, sessions: records, activeSession: { id: 'current-checkpoint' } })), sessions);
    await page.reload();
    await page.locator('.sidebar [data-page="history"]').click();
    for (const record of unfinished) {
      const button = page.locator(`[data-result="${record.id}"]`);
      const cells = page.locator('tr', { has: button }).locator('td');
      assert.match(await cells.nth(1).textContent(), /Incomplete/);
      assert.match(await cells.nth(3).textContent(), /^—/);
      await button.click();
      await page.getByRole('heading', { name: 'This record is not finished.' }).waitFor();
      assert.equal(await page.locator('.results-metrics strong').first().textContent(), 'Empty');
      await page.locator('.sidebar [data-page="history"]').click();
    }
    const historyRow = page.locator('tr', { has: page.locator('[data-result="incomplete-metadata"]') });
    assert.equal(await historyRow.locator('td').nth(2).textContent(), '1 / —');
    assert.equal(await historyRow.locator('td').nth(4).textContent(), '—');
    await page.locator('[data-result="incomplete-metadata"]').click();
    assert.deepEqual(await page.locator('.results-metrics strong').allTextContents(), ['Empty', '1', '—', '—']);
    const rows = page.locator('#result-next tbody tr');
    assert.equal(await rows.count(), 3);
    assert.match(await rows.nth(0).textContent(), /Round details unavailable/);
    assert.equal(await rows.nth(1).locator('td').nth(2).textContent(), '— / 4');
    assert.match(await rows.nth(2).textContent(), /Excluded/);
    assert.equal(await page.locator('.trial-bars .chart-point').count(), 1);
    const setup = await page.locator('#result-next aside').textContent();
    for (const field of ['— targets · 8 s', 'Viewport — × 900', 'distance — cm', 'Reversals — · boundary hits —']) assert.ok(setup.includes(field), field);
    await page.locator('.sidebar [data-page="history"]').click();
    await page.locator('[data-result="summary-only"]').click();
    assert.equal(await page.locator('.results-metrics strong').first().textContent(), '0.73');
    assert.equal(await page.locator('#session-note').inputValue(), sessions[0].note);
    assert.match(await page.locator('#result-next').textContent(), /Training settings unavailable/);
    assert.deepEqual((await backup(page)).sessions, sessions);
    const original = 'unreadable earlier data';
    await page.evaluate(text => localStorage.setItem('focus-tracker.v1', text), original);
    const [recovery] = await Promise.all([page.waitForEvent('download'), page.locator('#export-button').click()]);
    assert.equal(await readFile(await recovery.path(), 'utf8'), original);
  });

  await scenario('assessment-calibration-and-resize', async page => {
    await page.locator('#training-mode').selectOption('assessment');
    await page.locator('#start-button').click();
    assert.match(await page.locator('#toast').textContent(), /Calibrate this display/);
    assert.equal((await backup(page)).sessions.length, 0);
    await calibrate(page);
    await page.locator('#start-button').click();
    assert.match(await page.locator('#toast').textContent(), /viewing distance/);
    assert.equal((await backup(page)).sessions.length, 0);
    await page.locator('#distance-confirm').check();
    const locks = await page.evaluate(() => {
      document.querySelector('#start-button').click();
      return ['#training-mode', '#targets', '#trials', '#trackingSeconds', '#speed'].map(selector => document.querySelector(selector).disabled);
    });
    assert.ok(locks.every(Boolean));
    await page.getByRole('button', { name: 'Checking the display…' }).waitFor();
    await page.clock.runFor(650);
    const before = await record(page);
    assert.equal(before.mode, 'assessment');
    assert.ok(before.calibrationId);
    assert.equal(before.summary.score, null);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.clock.runFor(80);
    const changed = await record(page, session => session.status === 'paused');
    assert.equal(changed.quality.comparable, false);
    assert.equal(changed.status, 'paused');
    assert.equal(current(changed).valid, false);
    await page.locator('#resume-button').click();
    await page.clock.runFor(80);
    assert.equal((await record(page)).status, 'paused');
    assert.equal(current(await record(page)).seed, current(changed).seed);
    await shot(page, 'edge-assessment-resize');
    const ended = await finishPartial(page);
    assert.equal(ended.completed, false);
    assert.equal(ended.summary.score, null);
  });

  await scenario('invalid-restart-and-feedback-pause', async page => {
    let snapshot = await begin(page);
    await page.locator('#pause-button').click();
    snapshot = await record(page, session => session.status === 'paused');
    assert.equal(current(snapshot).invalidReason, 'manual_pause');
    assert.equal(snapshot.summary.invalidTrials, 1);
    await resumeAndCheck(page, snapshot, 1);
    await page.clock.runFor(2600);
    assert.equal(current(await record(page, session => current(session).phases.at(-1)?.phase === 'track')).phases.at(-1).phase, 'track');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    snapshot = await record(page, session => session.status === 'paused');
    assert.equal(current(snapshot).invalidReason, 'hidden');
    await resumeAndCheck(page, snapshot, 2);
    await page.clock.runFor(2600);
    await page.clock.fastForward(600);
    snapshot = await record(page, session => session.status === 'paused');
    assert.equal(current(snapshot).invalidReason, 'frame_gap');
    await resumeAndCheck(page, snapshot, 3);
    await page.clock.runFor(7800);
    assert.equal(current(await record(page, session => current(session).phases.at(-1)?.phase === 'recall')).phases.at(-1).phase, 'recall');
    await page.clock.fastForward(600);
    snapshot = await record(page, session => session.status === 'paused');
    assert.equal(current(snapshot).invalidReason, 'frame_gap');
    await shot(page, 'edge-interruption');
    await resumeAndCheck(page, snapshot, 4);
    await page.clock.runFor(7800);
    await submitTargets(page);
    const feedback = await record(page, session => current(session).valid === true);
    assert.equal(answered(feedback).length, 1);
    assert.equal(current(feedback).valid, true);
    await page.locator('#pause-button').click();
    await page.clock.runFor(3000);
    assert.equal(answered(await record(page)).length, 1);
    await page.locator('#resume-button').click();
    await page.clock.runFor(1650);
    const next = await record(page, session => session.trials.length > feedback.trials.length);
    assert.equal(answered(next).length, 1);
    assert.equal(next.summary.invalidTrials, 4);
    assert.equal(current(next).speed, 0.92, 'feedback resume must not adapt twice');
    assert.equal(next.summary.pendingTrials, 1);
    await finishPartial(page);
  });

  await scenario('webgl-context-loss', async page => {
    await begin(page, 'assessment');
    const actualLoss = await page.evaluate(() => {
      const canvas = document.querySelector('#main-content canvas');
      const extension = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (extension) extension.loseContext();
      else canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      return !!extension;
    });
    await page.getByRole('heading', { name: '3D display interrupted' }).waitFor();
    assert.equal(await page.locator('#pause-button').isDisabled(), true);
    const lost = await record(page, session => session.status === 'paused');
    assert.equal(current(lost).invalidReason, 'webgl_lost');
    assert.equal(lost.summary.score, null);
    await page.clock.runFor(9000);
    assert.equal((await record(page)).status, 'paused');
    assert.equal(answered(await record(page)).length, 0);
    await shot(page, 'edge-webgl-loss');
    const ended = await finishPartial(page);
    assert.equal(ended.summary.score, null);
    assert.equal(ended.completed, false);
    assert.equal(actualLoss, true, 'test should use the real WebGL context loss extension');
  });

  await scenario('quota-full-result-download', async page => {
    await begin(page);
    for (let index = 0; index < 5; index++) {
      await page.clock.runFor(7800);
      if (index === 4) {
        await record(page, session => session.trials.length === 5 && current(session).phases.at(-1)?.phase === 'recall');
        await page.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('Quota exceeded in isolated browser test', 'QuotaExceededError'); }; });
      }
      await submitTargets(page, index + 1);
      await page.clock.runFor(1650);
    }
    await page.locator('#download-unsaved').waitFor();
    assert.match(await page.locator('#result-save-state').textContent(), /not saved/);
    const [fullDownload] = await Promise.all([page.waitForEvent('download'), page.locator('#download-unsaved').click()]);
    const unsaved = JSON.parse(await readFile(await fullDownload.path(), 'utf8'));
    assert.equal(unsaved.completed, true);
    assert.equal(unsaved.summary.totalTrials, 5);
    assert.equal(answered(unsaved).length, 5);
    assert.equal(unsaved.persisted, false);
    await fullDownload.saveAs(fileURLToPath(new URL('edge-quota-complete-record.json', output)));
    const [backupDownload] = await Promise.all([page.waitForEvent('download'), page.locator('#export-button').click()]);
    const merged = JSON.parse(await readFile(await backupDownload.path(), 'utf8'));
    const complete = merged.sessions.find(item => item.id === unsaved.id);
    assert.equal(complete.completed, true);
    assert.equal(answered(complete).length, 5);
    assert.notEqual((await record(page)).completed, true, 'persisted data remains an older checkpoint after quota failure');
    const original = 'unreadable earlier data';
    await page.evaluate(text => { Storage.prototype.getItem = () => text; }, original);
    const [recovery] = await Promise.all([page.waitForEvent('download'), page.locator('#export-button').click()]);
    const recovered = JSON.parse(await readFile(await recovery.path(), 'utf8'));
    assert.equal(recovered.originalStorageText, original);
    assert.deepEqual(recovered.sessions.find(item => item.id === unsaved.id), unsaved);
    await page.evaluate(() => { Storage.prototype.getItem = () => { throw new Error('Browser storage unavailable'); }; });
    const [memory] = await Promise.all([page.waitForEvent('download'), page.locator('#export-button').click()]);
    const cached = JSON.parse(await readFile(await memory.path(), 'utf8'));
    assert.deepEqual(cached.sessions.find(item => item.id === unsaved.id), unsaved);
    await shot(page, 'edge-quota-recovery');
  });
  assert.deepEqual(pageErrors, [], 'browser scripts must not throw');
  assert.deepEqual(failures, [], 'edge scenarios must pass');
  console.log(JSON.stringify({ passed: true, scenarios: results, screenshots: fileURLToPath(output) }));
} finally { await browser.close(); }
