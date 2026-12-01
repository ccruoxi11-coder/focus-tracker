import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';
const output = new URL('../test-results/ui-polish/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [];
const missing = [];
const layouts = [];
const phases = [];
const contexts = [];
const shot = async (page, name) => {
  // A full-page capture can resize the active stimulus and invalidate the round.
  const active = await page.locator('body').evaluate(body => body.classList.contains('is-tracking'));
  await page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), fullPage: !active });
  await page.screenshot({ path: fileURLToPath(new URL(name + '-viewport.png', output)) });
};
async function newContext(locale = 'zh', options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  contexts.push(context);
  await context.addInitScript(locale => { localStorage.setItem('focus-lab.tour', 'seen'); localStorage.setItem('focus-lab.locale', locale); }, locale);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400 && response.url().startsWith(base)) missing.push(response.url()); });
  return { context, page };
}
async function go(page, route) {
  await page.goto(base + '/#' + route);
  await page.locator(route === 'home' ? '#landing h1' : '#main-content h1').waitFor();
  await page.waitForFunction(route => document.body.dataset.page === route, route);
  // Measure the settled page after its optional 200 ms entry transition.
  await page.waitForTimeout(300);
}
async function data(page) { return page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1') || '{"sessions":[]}')); }
async function current(page) { return (await data(page)).sessions.at(-1); }
async function box(page, selector) { return page.locator(selector).evaluate(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; }); }
async function insideViewport(page, selector) {
  const r = await box(page, selector);
  const viewport = page.viewportSize();
  const fits = r.x >= -1 && r.y >= -1 && r.right <= viewport.width + 1 && r.bottom <= viewport.height + 1;
  if (!fits) console.log(JSON.stringify(await page.locator(selector).evaluate(element => { const ancestors = []; while (element) { const css = getComputedStyle(element); ancestors.push({ tag: element.tagName, id: element.id, className: element.className, style: element.getAttribute('style'), transform: css.transform, filter: css.filter, backdropFilter: css.backdropFilter, perspective: css.perspective, contain: css.contain, willChange: css.willChange }); element = element.parentElement; } return { ancestors }; })));
  assert.ok(fits, selector + ' must fit the viewport: ' + JSON.stringify(r));
  return r;
}
try {
  for (const locale of ['zh', 'en']) {
    const { context, page } = await newContext(locale);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      for (const route of ['home', 'dashboard', 'training', 'history', 'plan', 'guide']) {
        await go(page, route);
        assert.equal(await page.locator('html').getAttribute('lang'), 'en');
        assert.doesNotMatch(await page.locator('body').innerText(), /\p{Script=Han}/u, route + ' contains untranslated copy');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${locale}/${width}/${route} overflow`);
        if (width <= 390 && !['home', 'training'].includes(route)) {
          await insideViewport(page, '.sidebar');
          assert.equal(await page.locator(`.sidebar nav [data-page="${route}"]`).getAttribute('aria-current'), 'page');
          assert.ok((await page.locator(`.sidebar nav [data-page="${route}"]`).innerText()).length > 0);
        }
        if (route === 'training') {
          assert.equal(await page.locator('#start-button').count(), 1);
          assert.equal(await page.locator('#start-button').isEnabled(), true);
          if (width <= 390 || width === 1440) await insideViewport(page, '#start-button');
          if (width <= 390) assert.equal(await page.locator('.sidebar').isVisible(), false);
        }
        layouts.push({ locale, width, route, passed: true });
        if (locale === 'zh' && ((width === 1440 && ['home', 'training'].includes(route)) || (width === 390 && ['home', 'dashboard', 'training'].includes(route)))) {
          await page.waitForTimeout(300);
          await shot(page, `after-${route}-${width === 1440 ? 'desktop' : 'mobile'}`);
        }
      }
      console.log(`layouts ${locale}/${width} passed`);
    }
    await context.close();
  }

  const { context, page } = await newContext('zh');
  await go(page, 'history');
  await page.locator('.empty-table [data-action="quick"]').click();
  await page.locator('#targets').waitFor();
  assert.equal(await page.locator('#trials').inputValue(), '5', 'empty state must open the short practice');
  await page.locator('#targets').selectOption('2');
  await page.locator('#trackingSeconds').selectOption('5');
  assert.equal(await page.locator('#targets').inputValue(), '2', 'ordinary controls must not trigger route rendering');
  await page.clock.install();
  await page.locator('#start-button').click();
  await page.clock.runFor(650);
  assert.equal(await page.locator('#training-surface').getAttribute('data-phase'), 'identify');
  const initial = await box(page, '#arena');
  assert.ok(initial.y >= 64 && initial.bottom <= (await box(page, '.training-answer-dock')).y, 'mobile dock must not cover the stimulus');
  phases.push({ phase: 'identify', arena: initial });
  await page.clock.runFor(2600);
  assert.equal(await page.locator('#training-surface').getAttribute('data-phase'), 'track');
  phases.push({ phase: 'track', arena: await box(page, '#arena') });
  await page.clock.runFor(5100);
  assert.equal(await page.locator('#training-surface').getAttribute('data-phase'), 'recall');
  phases.push({ phase: 'recall', arena: await box(page, '#arena') });
  assert.deepEqual(phases[1].arena, initial, 'identify/track geometry must match');
  assert.deepEqual(phases[2].arena, initial, 'identify/recall geometry must match');
  assert.equal(await page.locator('#submit-button').isDisabled(), true);
  for (let id = 0; id < 8; id++) {
    await insideViewport(page, `[data-ball="${id}"]`);
    assert.equal(await page.locator(`[data-ball="${id}"]`).isEnabled(), true);
    assert.ok(await page.locator(`[data-ball="${id}"]`).evaluate(element => { const r = element.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === element; }), 'number must be clickable, not covered');
  }
  await insideViewport(page, '#submit-button');
  const session = await current(page);
  const trial = session.trials.at(-1);
  for (const id of trial.targets) await page.locator(`[data-ball="${id}"]`).click();
  assert.equal(await page.locator('#submit-button').isEnabled(), true);
  assert.equal(await page.locator('#selection-count').innerText(), '2 / 2');
  await shot(page, 'after-mobile-recall');
  await page.locator('#submit-button').click();
  await page.clock.runFor(20);
  assert.equal((await current(page)).summary.correctTrials, 1, 'a complete answer must be saved exactly once');
  await page.locator('#quit-button').click();
  await page.locator('#confirm-leave').click();
  const saved = await data(page);
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].status, 'partial');
  await go(page, 'history');
  await page.locator('#history-mode').selectOption('assessment');
  await page.locator('#clear-history-filter').click();
  assert.equal(await page.locator('#history-mode').inputValue(), 'all');
  assert.equal(await page.locator('tbody tr').count(), 1);
  assert.deepEqual((await data(page)).sessions, saved.sessions, 'filter reset must preserve records');
  await go(page, 'training');
  await page.locator('#training-mode').selectOption('assessment');
  await page.locator('#open-calibration').click();
  await page.locator('#viewing-distance').fill('50');
  await page.locator('#save-calibration').click();
  await page.locator('#distance-confirm').check();
  assert.equal(await page.locator('#distance-confirm').isChecked(), true, 'distance checkbox must keep its state');
  assert.ok((await data(page)).calibration?.id);
  await context.close();

  const reduced = await newContext('zh', { reducedMotion: 'reduce' });
  for (const route of ['home', 'dashboard', 'training']) {
    await go(reduced.page, route);
    assert.equal(await reduced.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    await reduced.page.waitForTimeout(350);
    assert.equal(await reduced.page.evaluate(() => document.getAnimations().filter(animation => animation.playState === 'running').length), 0, route + ' should have no running UI animations with reduced motion');
  }
  await reduced.page.locator('#tour-button').click();
  await reduced.page.locator('.driver-popover').waitFor();
  for (let step = 0; step < 3; step++) await reduced.page.locator('.driver-popover-next-btn').click();
  assert.equal(await reduced.page.locator('.driver-popover-title').innerText(), 'How to answer');
  assert.equal(await reduced.page.locator('body').evaluate(element => element.classList.contains('driver-active')), true);
  assert.equal(await reduced.page.locator('.selection-row').isVisible(), true, 'the guide must reveal the answer example');
  await insideViewport(reduced.page, '.selection-row');
  await shot(reduced.page, 'after-tour-selection');
  await reduced.page.locator('.driver-popover-close-btn').click();
  assert.equal((await data(reduced.page)).sessions.length, 0, 'the guide must not create a training record');
  await reduced.context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  const report = { passed: true, chrome: browser.version(), layouts, phases, tests: '48 saved-language/viewport/route layouts; mobile answer dock reachability and stable geometry; real answer persistence; empty-state CTA and filter reset; checkbox interaction; reduced motion; visible answer guide without records; no script or resource errors' };
  await writeFile(new URL('after-report.json', output), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} catch (error) {
  console.error('UI polish check failed:', error.message);
  for (const context of contexts) for (const page of context.pages()) await shot(page, 'ui-polish-failure').catch(() => {});
  throw error;
} finally { await browser.close(); }
