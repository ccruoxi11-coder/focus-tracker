import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');

const output = new URL('../test-results/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
try {
  await page.clock.install();
  await page.goto('http://127.0.0.1:4173');
  await page.getByRole('heading', { name: '每一次专注，都算数。' }).waitFor();
  await page.screenshot({ path: fileURLToPath(new URL('dashboard.png', output)), fullPage: true });
  await page.locator('[data-action="quick"]').click();
  await page.locator('#targets').selectOption('2');
  await page.locator('#trackingSeconds').selectOption('5');
  await page.locator('#start-button').click();
  assert.match(await page.locator('#phase-label').textContent(), /记住 2/);
  await page.screenshot({ path: fileURLToPath(new URL('identify.png', output)), fullPage: true });
  await page.clock.runFor(2600);
  assert.match(await page.locator('#phase-label').textContent(), /持续追踪/);
  await page.locator('#pause-button').click();
  await page.clock.runFor(15000);
  assert.equal(await page.locator('#phase-label').textContent(), '练习已暂停');
  await page.locator('#resume-button').click();
  await page.screenshot({ path: fileURLToPath(new URL('tracking.png', output)), fullPage: true });
  await page.clock.runFor(5100);
  assert.match(await page.locator('#phase-label').textContent(), /请选择/);
  await page.screenshot({ path: fileURLToPath(new URL('recall.png', output)), fullPage: true });
  for (let trial = 0; trial < 5; trial++) {
    await page.locator('[data-ball="0"]').click();
    await page.locator('[data-ball="1"]').click();
    await page.locator('#submit-button').click();
    await page.clock.runFor(1600);
    if (trial < 4) await page.clock.runFor(7600);
  }
  await page.getByRole('heading', { name: '做得不错，完成了这次专注。' }).waitFor();
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')));
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].trials.length, 5);
  assert.equal(saved.sessions[0].completed, true);
  await page.locator('#session-note').fill('浏览器验收备注');
  await page.locator('#save-note').click();
  await page.reload();
  await page.locator('[data-page="history"]').click();
  await page.locator('[data-result]').click();
  assert.equal(await page.locator('#session-note').inputValue(), '浏览器验收备注');
  await page.locator('[data-page="dashboard"]').click();
  await page.locator('[data-action="train"]').click();
  await page.locator('#trials').selectOption('20');
  await page.locator('#targets').selectOption('4');
  await page.locator('#trackingSeconds').selectOption('8');
  await page.locator('#start-button').click();
  for (let trial = 0; trial < 20; trial++) {
    await page.clock.runFor(10600);
    for (let id = 0; id < 4; id++) await page.locator(`[data-ball="${id}"]`).click();
    await page.locator('#submit-button').click();
    await page.clock.runFor(1600);
  }
  await page.locator('[data-page="dashboard"]').click();
  await page.locator('.chart-svg').waitFor();
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')));
  assert.equal(saved.sessions.length, 2);
  assert.equal(saved.sessions[1].trials.length, 20);
  await page.screenshot({ path: fileURLToPath(new URL('dashboard-results.png', output)), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['dashboard', 'training', 'history', 'plan', 'guide']) {
    await page.locator(`[data-page="${route}"]`).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, route + ' mobile overflow');
    await page.screenshot({ path: fileURLToPath(new URL(`mobile-${route}.png`, output)), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, completeSessions: saved.sessions.length, tested: 'quick + 20 rounds, pause, notes, reload, trend, five mobile pages', screenshots: output.pathname }));
} finally { await browser.close(); }
