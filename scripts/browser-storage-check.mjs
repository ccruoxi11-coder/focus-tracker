import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || undefined, headless: true, args: ['--enable-unsafe-swiftshader'] });
const base = (process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const key = 'focus-tracker.v1';

async function checkConcurrentEdits(useFallback) {
  const context = await browser.newContext();
  try {
    if (useFallback) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    const pages = await Promise.all([context.newPage(), context.newPage()]);
    await Promise.all(pages.map(page => page.goto(base + '/#plan')));
    await pages[0].locator('#weekly-goal').selectOption('4');
    await pages[1].locator('#plan-start').fill('2031-02-03');
    await Promise.all(pages.map(page => page.locator('#save-plan').click()));
    await Promise.all(pages.map(page => page.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Plan saved')));
    const saved = await pages[0].evaluate(key => JSON.parse(localStorage.getItem(key)), key);
    assert.deepEqual(saved.plan, { startDate: '2031-02-03', weeklyGoal: 4 });

    await Promise.all(pages.map(page => page.reload()));
    await pages[0].locator('#weekly-goal').selectOption('2');
    await pages[1].locator('#weekly-goal').selectOption('8');
    await pages[0].locator('#save-plan').click();
    await pages[0].waitForFunction(() => document.querySelector('#toast').textContent === 'Plan saved');
    await pages[1].locator('#save-plan').click();
    await pages[1].waitForFunction(() => document.querySelector('#toast').textContent.includes('Another tab changed this field'));
    assert.equal(await pages[1].evaluate(key => JSON.parse(localStorage.getItem(key)).plan.weeklyGoal, key), 2);

    // Both tabs submit overlapping batches of distinct records through the
    // production writer. Every transaction must observe all preceding writes.
    await Promise.all(pages.map((page, tab) => page.evaluate(async tab => {
      const { createLocalWriter } = await import('./local-writes.js');
      const writer = createLocalWriter();
      await Promise.all(Array.from({ length: 64 }, (_, i) => writer.update(data => { data.sessions.push({ id: `${tab}-${i}` }); })));
    }, tab)));
    await Promise.all(pages.map(page => page.waitForFunction(key => new Set(JSON.parse(localStorage.getItem(key)).sessions.map(session => session.id)).size === 128, key, { timeout: 3500 })));
    const preserved = await pages[0].evaluate(async key => {
      const { createLocalWriter } = await import('./local-writes.js');
      const writer = createLocalWriter();
      const attempt = async () => {
        try { await writer.update(data => { data.plan.weeklyGoal = 6; }); return false; }
        catch { return true; }
      };
      localStorage.setItem(key, 'interrupted backup');
      const malformed = await attempt() && localStorage.getItem(key) === 'interrupted backup';
      localStorage.removeItem(key);
      const cleared = await attempt() && localStorage.getItem(key) === null;
      return { malformed, cleared };
    }, key);
    assert.deepEqual(preserved, { malformed: true, cleared: true });
    console.log(`${useFallback ? 'IndexedDB' : 'Web Locks'}: independent edits merged, conflicting edit flagged, 128 cross-tab saves retained`);
  } finally { await context.close(); }
}

async function checkUnavailableStorage() {
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined });
      localStorage.setItem('focus-lab.tour', 'seen');
    });
    const page = await context.newPage();
    await page.goto(base + '/#training');
    await page.locator('#start-button').click();
    await page.waitForFunction(() => document.querySelector('#training-save-status').textContent.includes('Safe saving is unavailable'));
    await page.locator('#quit-button').click();
    await page.locator('#confirm-leave').click();
    await page.locator('#result-save-state').getByText(/Safe saving is unavailable/).waitFor();
    const download = page.waitForEvent('download');
    await page.locator('#download-unsaved').click();
    const recovered = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(recovered.status, 'partial');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
    console.log('IndexedDB unavailable even with Web Locks: save failure visible and finished session downloadable');
  } finally { await context.close(); }
}

async function checkFinishWhileQueued() {
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    await context.addInitScript(() => localStorage.setItem('focus-lab.tour', 'seen'));
    const holder = await context.newPage();
    await holder.goto(base + '/#plan');
    const trainer = await context.newPage();
    await trainer.goto(base + '/#training');
    await trainer.locator('#start-button').click();
    await trainer.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.sessions?.[0]?.status === 'running', key);
    await holder.evaluate(key => new Promise(ready => {
      navigator.locks.request(key, () => new Promise(release => { window.releaseTestWrite = release; ready(); }));
    }), key);
    await trainer.locator('#quit-button').click();
    await trainer.locator('#confirm-leave').click();
    await trainer.locator('#training-save-status').getByText('Saving your session…').waitFor();
    assert.equal(await trainer.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), false);
    const download = trainer.waitForEvent('download');
    await trainer.locator('#export-button').click();
    const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(exported.sessions[0].status, 'partial');
    await trainer.evaluate(() => { location.hash = 'history'; });
    await trainer.waitForFunction(() => location.hash === '#training');
    await holder.evaluate(() => window.releaseTestWrite());
    await trainer.waitForFunction(() => document.body.dataset.page === 'history');
    const saved = await trainer.evaluate(key => JSON.parse(localStorage.getItem(key)).sessions, key);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].status, 'partial');
    assert.equal(saved[0].id, exported.sessions[0].id);
    assert.equal(saved[0].durationSeconds, exported.sessions[0].durationSeconds);
    console.log('Finishing while queued: backup available, navigation deferred, one final record, timing preserved');
  } finally { await context.close(); }
}

try {
  await checkConcurrentEdits(false);
  await checkConcurrentEdits(true);
  await checkFinishWhileQueued();
  await checkUnavailableStorage();
} finally { await browser.close(); }
