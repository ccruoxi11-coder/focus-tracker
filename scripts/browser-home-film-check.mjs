import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';
const output = new URL('../test-results/home-film/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [], missing = [], layouts = [], frames = [];
const contexts = [];

async function create(locale = 'zh', options = {}, noWebGL = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  contexts.push(context);
  await context.addInitScript(({ locale, noWebGL }) => {
    localStorage.setItem('focus-lab.tour', 'seen');
    localStorage.setItem('focus-lab.locale', locale);
    window.__recordWrites = 0;
    const originalSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key === 'focus-tracker.v1') window.__recordWrites++; return originalSet.call(this, key, value); };
    window.__glDeletes = 0;
    window.__glDraws = 0;
    for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      const proto = window[name]?.prototype;
      if (!proto) continue;
      for (const key of ['deleteBuffer', 'deleteTexture', 'deleteProgram', 'drawElements', 'drawArrays']) {
        const fn = proto[key];
        if (typeof fn !== 'function') continue;
        proto[key] = function (...args) { if (key.startsWith('delete')) window.__glDeletes++; else window.__glDraws++; return fn.apply(this, args); };
      }
    }
    if (noWebGL) {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) { return /^webgl/.test(type) ? null : getContext.call(this, type, ...args); };
    }
  }, { locale, noWebGL });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.url().startsWith(base) && response.status() >= 400) missing.push({ url: response.url(), status: response.status() }); });
  return { context, page };
}
async function open(page, route = 'home') {
  await page.goto(base + '/#' + route);
  await page.waitForFunction(route => document.body.dataset.page === route, route);
  if (route === 'home') await page.waitForFunction(() => ['ready', 'static', 'fallback'].includes(document.querySelector('#focus-film').dataset.scene));
  if (route === 'home') await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(180);
}
async function shot(page, name, full = false) { await page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), fullPage: full }); }
async function box(page, selector) { return page.locator(selector).evaluate(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; }); }
async function reachable(page, selector, { minimum = 44 } = {}) {
  const r = await box(page, selector);
  const viewport = page.viewportSize();
  assert.ok(r.width >= minimum && r.height >= minimum, `${selector} touch target: ${JSON.stringify(r)}`);
  assert.ok(r.x >= -1 && r.y >= -1 && r.right <= viewport.width + 1 && r.bottom <= viewport.height + 1, `${selector} outside viewport: ${JSON.stringify(r)}`);
  assert.ok(await page.locator(selector).evaluate(element => { const r = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), selector + ' is covered');
}
async function progress(page, value) {
  await page.evaluate(value => {
    const film = document.querySelector('#focus-film');
    const header = document.querySelector('.landing-bar').getBoundingClientRect().height;
    const top = film.getBoundingClientRect().top + document.documentElement.scrollTop - header;
    scrollTo({ top: top + value * (film.getBoundingClientRect().height - innerHeight + header), behavior: 'instant' });
  }, value);
  await page.waitForFunction(value => Math.abs(Number(document.querySelector('#focus-film').dataset.progress) - value) < .025, value);
  await page.waitForTimeout(160);
}
async function noRecords(page) {
  assert.equal(await page.evaluate(() => localStorage.getItem('focus-tracker.v1')), null, 'presentation must not create training records');
  assert.equal(await page.evaluate(() => window.__recordWrites), 0);
}

try {
  for (const locale of ['zh', 'en']) {
    const { context, page } = await create(locale);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await open(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${locale}/${width}: horizontal overflow`);
      await reachable(page, '#focus-film [data-action="train"]');
      await reachable(page, '#focus-film [data-story-watch]');
      await reachable(page, '#focus-film [data-story-step="0"]');
      const copy = await box(page, '.film-copy');
      const bottom = await box(page, '.film-bottom');
      assert.ok(copy.bottom <= bottom.y, `${locale}/${width}: copy overlaps actions`);
      assert.equal(await page.locator('#mobile-primary').isVisible(), false, 'a second mobile primary must not cover the film');
      await noRecords(page);
      layouts.push({ locale, width, passed: true });
      if (width === 390 || width === 1440) await shot(page, `home-${locale}-${width}`);
      if (locale === 'zh' && width === 320) {
        for (const [value, chapter] of [[.1, 0], [.5, 1], [.9, 2]]) {
          await progress(page, value);
          await reachable(page, '#focus-film [data-action="train"]');
          await shot(page, `small-320-chapter-${chapter}`);
        }
      }
    }
    await context.close();
    console.log('layout matrix ' + locale + ' passed');
  }

  const touch = await create('zh', { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  for (const [width, height] of [[320, 568], [390, 667], [390, 844]]) {
    await touch.page.setViewportSize({ width, height });
    await open(touch.page);
    await reachable(touch.page, '#focus-film [data-action="train"]');
    await reachable(touch.page, '#focus-film [data-story-watch]');
    await reachable(touch.page, '#focus-film [data-story-step="2"]');
    const target = await box(touch.page, '[data-story-step="2"]');
    await touch.page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
    await touch.page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
    await noRecords(touch.page);
    layouts.push({ locale: 'zh', width, height, touch: true, passed: true });
    if (height === 568) await shot(touch.page, 'small-phone-touch');
    if (height <= 667) for (const [value, chapter] of [[.1, 0], [.5, 1], [.9, 2]]) {
      await progress(touch.page, value);
      await reachable(touch.page, '#focus-film [data-action="train"]');
      await shot(touch.page, `touch-${width}-${height}-chapter-${chapter}`);
    }
  }
  await touch.context.close();

  const { context, page } = await create();
  await open(page);
  for (const [value, chapter] of [[.1, '0'], [.5, '1'], [.9, '2'], [.1, '0']]) {
    await progress(page, value);
    assert.equal(await page.locator('#focus-film').getAttribute('data-chapter'), chapter);
    await reachable(page, '#focus-film [data-action="train"]');
    const canvas = await page.locator('#film-canvas').screenshot();
    const hash = createHash('sha256').update(canvas).digest('hex');
    frames.push({ value, chapter, hash });
    await shot(page, `mobile-chapter-${chapter}${frames.length === 4 ? '-reverse' : ''}`);
  }
  assert.notEqual(frames[0].hash, frames[1].hash, 'the rendered scene must change on scroll');
  assert.notEqual(frames[1].hash, frames[2].hash, 'recall must render a distinct scene');
  await page.locator('[data-story-step="2"]').click();
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
  await page.locator('[data-story-step="0"]').click();
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '0');

  const watch = page.locator('#focus-film [data-story-watch]');
  await watch.click();
  await page.waitForFunction(() => document.querySelector('#focus-demo-video').currentTime > .3);
  assert.equal(await page.locator('#film-video-dialog').evaluate(dialog => dialog.open), true);
  const metadata = await page.locator('#focus-demo-video').evaluate(video => ({ duration: video.duration, width: video.videoWidth, height: video.videoHeight, type: video.currentSrc }));
  assert.ok(metadata.duration >= 11.5 && metadata.duration < 13);
  assert.equal(metadata.width, 960);
  await page.locator('#focus-demo-video').evaluate(video => { video.currentTime = 6; });
  await page.waitForFunction(() => document.querySelector('#focus-demo-video').currentTime >= 6);
  await shot(page, 'mobile-video-playing');
  await page.locator('[data-story-close]').click();
  assert.equal(await page.locator('#focus-demo-video').evaluate(video => video.paused), true);
  assert.equal(await watch.evaluate(element => document.activeElement === element), true, 'closing the film restores focus');
  await noRecords(page);
  const range = await context.request.get(base + '/media/focus-demo.mp4', { headers: { Range: 'bytes=0-1023' } });
  assert.equal(range.status(), 206);
  assert.match(range.headers()['content-type'], /video\/mp4/);
  assert.equal((await range.body()).length, 1024);
  const before = await page.evaluate(() => window.__glDeletes);
  await watch.click();
  await page.waitForFunction(() => !document.querySelector('#focus-demo-video').paused);
  await page.evaluate(() => { location.hash = 'dashboard'; });
  await page.waitForFunction(() => document.body.dataset.page === 'dashboard');
  assert.equal(await page.locator('#focus-film').getAttribute('data-active'), 'false');
  assert.equal(await page.locator('#film-canvas').evaluate(canvas => canvas.hidden), true);
  assert.equal(await page.locator('#focus-demo-video').evaluate(video => video.paused), true);
  assert.equal(await page.locator('#film-video-dialog').evaluate(dialog => dialog.open), false);
  assert.ok(await page.evaluate(before => window.__glDeletes > before, before), 'leaving the page must dispose WebGL resources');
  const draws = await page.evaluate(() => window.__glDraws);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__glDraws), draws, 'hidden homepage must stop rendering');
  await page.evaluate(() => { location.hash = 'home'; });
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.active === 'true' && document.querySelector('#focus-film').dataset.scene === 'ready');
  await progress(page, .5);
  await noRecords(page);

  // Verify the visibility handler without disturbing another user's browser tab.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(await page.locator('#focus-film').getAttribute('data-active'), 'false');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.scene === 'ready' && document.querySelector('#focus-film').dataset.active === 'true');

  // One scored round protects the existing training entry and answer controls.
  await page.locator('#focus-film [data-action="quick"]').click();
  await page.locator('#targets').selectOption('2');
  await page.locator('#trackingSeconds').selectOption('5');
  await page.clock.install();
  await page.locator('#start-button').click();
  await page.clock.runFor(8500);
  await page.waitForFunction(() => document.querySelector('#training-surface').dataset.phase === 'recall');
  const targets = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')).sessions.at(-1).trials.at(-1).targets);
  for (const id of targets) await page.locator(`#main-content [data-ball="${id}"]`).click();
  await page.locator('#submit-button').click();
  await page.clock.runFor(20);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')));
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].summary.correctTrials, 1);
  await context.close();

  const reduced = await create('en', { reducedMotion: 'reduce' });
  await open(reduced.page);
  assert.equal(await reduced.page.locator('#focus-film').getAttribute('data-scene'), 'static');
  assert.ok((await box(reduced.page, '#focus-film')).height < 1100, 'reduced motion must not require three screens of pinned scrolling');
  assert.equal(await reduced.page.locator('.film-pin').evaluate(element => getComputedStyle(element).position), 'relative');
  await reduced.page.locator('[data-story-step="2"]').click();
  assert.equal(await reduced.page.locator('#focus-film').getAttribute('data-chapter'), '2');
  assert.match(await reduced.page.locator('.film-poster').getAttribute('src'), /recall/);
  await shot(reduced.page, 'reduced-motion');
  await noRecords(reduced.page);
  await reduced.context.close();

  const fallback = await create('zh', {}, true);
  await open(fallback.page);
  assert.equal(await fallback.page.locator('#focus-film').getAttribute('data-scene'), 'fallback');
  await fallback.page.locator('[data-story-step="2"]').click();
  await fallback.page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
  assert.match(await fallback.page.locator('.film-poster').getAttribute('src'), /recall/);
  await shot(fallback.page, 'webgl-fallback');
  await fallback.page.locator('#focus-film [data-story-watch]').click();
  await fallback.page.waitForFunction(() => document.querySelector('#focus-demo-video').currentTime > .3);
  await fallback.page.locator('[data-story-close]').click();
  await noRecords(fallback.page);
  await fallback.context.close();

  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  const result = { passed: true, chrome: browser.version(), layouts, frames, video: metadata, tests: 'eight bilingual responsive layouts and three touch-phone layouts; reversible scroll/chapter navigation; distinct rendered frames; decoded/seekable film and focus restoration; HTTP range; visibility and route cleanup; reduced-motion and no-WebGL fallbacks; no presentation records; scored-round smoke test' };
  await writeFile(new URL('report.json', output), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  console.error('Home film check failed:', error.message);
  for (const context of contexts) for (const page of context.pages()) {
    if (!page.isClosed()) { await shot(page, 'failure').catch(() => {}); console.error(JSON.stringify(await page.evaluate(() => ({ route: document.body.dataset.page, film: document.querySelector('#focus-film')?.dataset, errors: document.querySelector('.film-video-status')?.textContent })).catch(() => ({})))); }
  }
  throw error;
} finally { await browser.close(); }
