import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = new URL('../test-results/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
await context.addInitScript(() => localStorage.setItem('focus-lab.tour', 'seen'));
const page = await context.newPage();
const baseUrl = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')));
async function active(attemptCount) {
  const snapshot = await page.waitForFunction(count => {
    const data = JSON.parse(localStorage.getItem('focus-tracker.v1'));
    const record = data?.sessions.find(item => item.id === data.activeSession?.id);
    return record?.trials.length === count && record;
  }, attemptCount);
  return snapshot.jsonValue();
}
async function startSession() {
  await page.locator('#start-button').click();
  await page.locator('#start-button').filter({ hasText: 'Checking the display' }).waitFor();
  await page.clock.runFor(600);
}
async function answer(correct, attemptCount) {
  const trial = (await active(attemptCount)).trials.at(-1);
  const ids = trial.targets.slice();
  if (!correct) ids[0] = Array.from({ length: 8 }, (_, id) => id).find(id => !ids.includes(id));
  for (const id of ids) await page.locator(`#main-content [data-ball="${id}"]`).click();
  await page.locator('#submit-button').click();
}
async function exportFile(action) {
  const wait = page.waitForEvent('download');
  await page.locator(`#main-content [data-action="${action}"]`).click();
  const download = await wait;
  return { name: download.suggestedFilename(), content: await readFile(await download.path(), 'utf8') };
}
try {
  await page.clock.install({ time: new Date('2026-11-26T08:00:00Z') });
  await page.goto(baseUrl + '/#dashboard');
  await page.getByRole('heading', { name: 'Training overview' }).waitFor();
  await page.evaluate(() => localStorage.setItem('focus-tracker.v1', JSON.stringify({ version: 1, settings: { targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 }, plan: { startDate: '2026-11-23', weeklyGoal: 6 }, sessions: [{ id: 'legacy-preservation-test', finishedAt: '2026-11-25T12:00:00Z', durationSeconds: 360, completed: true, settings: { targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 }, summary: { score: 0.731, accuracy: 50, totalTrials: 20, correctTrials: 10, totalHits: 60, totalTargets: 80 }, trials: Array.from({ length: 20 }, (_, index) => ({ speed: 0.8, correct: index % 2 === 0, hits: index % 2 === 0 ? 4 : 2, targetCount: 4 })), note: '旧记录保留' }] })));
  await page.reload();
  await page.locator('#main-content .week-panel [data-action="quick"]').click();
  await page.locator('#targets').selectOption('2');
  await page.locator('#trackingSeconds').selectOption('5');
  await page.screenshot({ path: fileURLToPath(new URL('v2-practice.png', output)), fullPage: true });
  await startSession();
  assert.match(await page.locator('#phase-label').textContent(), /Remember 2/);
  const oldSeed = (await active(1)).trials[0].seed;
  await page.locator('#pause-button').click();
  await page.clock.runFor(15000);
  assert.match(await page.locator('#phase-label').textContent(), /Paused/);
  await page.locator('#resume-button').click();
  const resumed = await active(2);
  assert.equal(resumed.trials[0].valid, false);
  assert.notEqual(resumed.trials.at(-1).seed, oldSeed);
  assert.equal(resumed.trials.at(-1).speed, resumed.trials[0].speed);
  for (let trial = 0; trial < 5; trial++) {
    await page.clock.runFor(7700);
    assert.match(await page.locator('#phase-label').textContent(), /Select the original/);
    assert.equal(await page.locator('#main-content [data-label-ball]').count(), 8);
    if (trial === 0) await page.screenshot({ path: fileURLToPath(new URL('v2-recall.png', output)), fullPage: true });
    await answer(trial % 2 === 0, trial + 2);
    await page.clock.runFor(1600);
  }
  await page.getByRole('heading', { name: 'Practice session complete.' }).waitFor();
  let data = await saved();
  const practice = data.sessions.at(-1);
  assert.equal(practice.completed, true);
  assert.equal(practice.summary.totalTrials, 5);
  assert.equal(practice.summary.invalidTrials, 1);
  assert.equal(data.activeSession, null);
  assert.equal(data.sessions[0].summary.score, 0.731);
  await page.locator('#session-note').fill('v2 浏览器验收备注');
  await page.locator('#save-note').click();
  await page.locator('#main-content [data-replay="1"]').click();
  await page.locator('[data-replay-action="endpoint"]').click();
  await page.locator('[data-replay-close]').click();
  await page.reload();
  await page.locator('.sidebar nav [data-page="history"]').click();
  await page.locator(`#main-content [data-result="${practice.id}"]`).click();
  assert.equal(await page.locator('#session-note').inputValue(), 'v2 浏览器验收备注');
  console.log('practice, interruption, legacy preservation, notes and replay passed');
  await page.locator('#main-content [data-action="train"]').click();
  await page.locator('#training-mode').selectOption('assessment');
  await page.locator('#open-calibration').click();
  await page.locator('#viewing-distance').fill('55');
  await page.locator('#save-calibration').click();
  await page.locator('#distance-confirm').check();
  assert.equal(await page.locator('#targets').isDisabled(), true);
  await page.screenshot({ path: fileURLToPath(new URL('v2-assessment-ready.png', output)), fullPage: true });
  await startSession();
  for (let trial = 0; trial < 30; trial++) {
    await page.clock.runFor(10200);
    assert.match(await page.locator('#phase-label').textContent(), /Select the original/);
    await answer(trial % 2 === 0, trial + 1);
    await page.clock.runFor(1600);
    if ((trial + 1) % 5 === 0) console.log(`assessment ${trial + 1}/30 valid rounds`);
  }
  await page.getByRole('heading', { name: 'This session met the estimate rules.' }).waitFor();
  data = await saved();
  const assessment = data.sessions.at(-1);
  assert.equal(assessment.mode, 'assessment');
  assert.equal(assessment.summary.totalTrials, 30);
  assert.equal(assessment.summary.stable, true);
  assert.equal(assessment.summary.reversalCount, 29);
  assert.ok(assessment.summary.score > 0);
  assert.equal(assessment.calibration.viewingDistanceCm, 55);
  assert.notEqual(assessment.comparisonKey, practice.comparisonKey);
  await page.screenshot({ path: fileURLToPath(new URL('v2-assessment-result.png', output)), fullPage: true });
  await page.locator('.sidebar nav [data-page="dashboard"]').click();
  await page.locator('.chart-svg').waitFor();
  assert.equal(await page.locator('.chart-svg .chart-point').count(), 1);
  await page.locator('.sidebar nav [data-page="history"]').click();
  const trials = await exportFile('export-trials');
  assert.match(trials.name, /trials\.tsv$/);
  assert.match(trials.content, /motion_seed/);
  assert.match(trials.content, /invalid/);
  assert.match((await exportFile('export-events')).content, /onset/);
  assert.equal(JSON.parse((await exportFile('export-dictionary')).content).BIDSCompliance, false);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['dashboard', 'training', 'history', 'plan', 'guide']) {
    if (route !== 'training' && await page.locator('body').getAttribute('data-page') === 'training') await page.locator('#help-button').click();
    await page.locator(`.sidebar nav [data-page="${route}"]`).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, route + ' mobile overflow');
    await page.screenshot({ path: fileURLToPath(new URL(`v2-mobile-${route}.png`, output)), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, sessions: data.sessions.length, controlledValidTrials: assessment.summary.totalTrials, tests: 'legacy + complete practice + interruption/restart + replay + complete assessment + notes/reload + grouped chart + all exports + five mobile pages' }));
} catch (error) {
  console.error('Browser check failed:', error.message);
  await page.screenshot({ path: fileURLToPath(new URL('v2-failure.png', output)), fullPage: true }).catch(() => {});
  throw error;
} finally { await browser.close(); }
