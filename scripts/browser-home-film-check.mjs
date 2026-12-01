import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';
const output = new URL('../test-results/home-film/', import.meta.url);
const delivery = process.argv.includes('--export-screenshots') ? new URL('../docs/screenshots/', import.meta.url) : null;
await mkdir(output, { recursive: true });
if (delivery) await mkdir(delivery, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const errors = [], missing = [], layouts = [], frames = [];
const contexts = [];

async function create(locale = 'zh', options = {}, noWebGL = false, saveData = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  contexts.push(context);
  await context.addInitScript(({ locale, noWebGL, saveData }) => {
    // Chrome may reclassify localhost during a software-rendered test run.
    Object.defineProperty(navigator, 'connection', { configurable: true,
      value: Object.assign(new EventTarget(), { saveData, effectiveType: saveData ? '2g' : '4g' }) });
    localStorage.setItem('focus-lab.tour', 'seen');
    if (locale) localStorage.setItem('focus-lab.locale', locale);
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
  }, { locale, noWebGL, saveData });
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

async function deckGeometry(page) {
  return page.locator('.film-deck').evaluate(deck => {
    const rect = element => {
      const { top, left, width, height } = element.getBoundingClientRect();
      return { top, left, width, height };
    };
    return {
      bounds: rect(deck),
      cards: [...deck.querySelectorAll('[data-card]')].map(card => ({
        ...rect(card),
        depth: Number(getComputedStyle(card).zIndex),
        scale: new DOMMatrixReadOnly(getComputedStyle(card).transform).a,
        activeFocus: [...card.querySelectorAll('a, button, [tabindex]')].some(element => element.tabIndex >= 0 && !element.closest('[inert]')),
        interactive: getComputedStyle(card).pointerEvents !== 'none' && !card.closest('[inert]'),
        posterOffset: new DOMMatrixReadOnly(getComputedStyle(card.querySelector('.film-poster')).transform).m42
      })),
      rearEdges: ['::before','::after'].map(selector => {
        const style = getComputedStyle(deck, selector);
        return { top: parseFloat(style.top), visible: style.content !== 'none' && style.opacity > 0 && style.display !== 'none' };
      })
    };
  });
}

async function touchSlide(session, fromY, toY, steps) {
  const contact = (type, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: y === undefined ? [] : [{ x: 150, y, id: 1 }]
  });
  await contact('touchStart', fromY);
  for (let i = 1; i <= steps; i++) {
    await contact('touchMove', Math.round(fromY + (toY - fromY) * i / steps));
  }
  await contact('touchEnd');
}

async function checkDeck(page, context) {
  await progress(page, 0);
  const first = await deckGeometry(page);
  assert.equal(first.cards.length, 3);
  assert.ok(first.rearEdges.every(edge => edge.visible), 'both rear rims must be visible at entry');
  assert.ok(Math.abs(first.rearEdges[1].top - first.rearEdges[0].top - 8) <= 1, 'separate the two exposed rear rims by eight pixels');
  assert.ok(Math.abs(first.cards[0].top - first.bounds.top - first.rearEdges[1].top - 8) <= 2, 'the front face must leave both rims exposed');

  for (const index of [1, 2]) {
    await progress(page, index / 3);
    const { bounds, cards } = await deckGeometry(page);
    const front = cards[index], rear = cards[index - 1];
    const split = (front.top - bounds.top) / bounds.height;
    assert.ok(split > .2 && split < .8 && rear.top < front.top, 'two cards must be visible midway through the cover');
    assert.ok(front.depth > rear.depth, 'the entering card must cover its predecessor');
    assert.ok(Math.abs(front.posterOffset) > 1 && Math.abs(front.posterOffset) <= 13, 'limit the incoming image parallax to the card interior');
    await progress(page, index / 3 + .11);
    const settled = await deckGeometry(page);
    const behind = settled.cards[index - 1];
    assert.ok(Math.abs(behind.scale - .96) < .006, 'the previous card must recede to 96%');
    assert.ok(!behind.activeFocus && !behind.interactive, 'an occluded card must not receive input');
    assert.equal(await page.locator('#focus-film canvas').count(), 1);
    assert.equal(await page.locator('#film-canvas').evaluate(canvas => canvas.closest('[data-card]').dataset.card), String(index));
    assert.ok(await page.locator('[data-story-step="' + index + '"]').getAttribute('aria-pressed') === 'true');
  }
  await progress(page, 0);
  assert.deepEqual((await deckGeometry(page)).cards, first.cards, 'all card geometry must reverse exactly');

  const session = await context.newCDPSession(page);
  await touchSlide(session, 560, 210, 16);
  await page.waitForFunction(() => Number(document.querySelector('#focus-film').dataset.progress) > .08);
  await touchSlide(session, 560, 180, 3);
  await page.waitForFunction(() => Number(document.querySelector('#focus-film').dataset.progress) > .27);
  // Chrome's native fling can continue past the deck after a fast finger lift.
  await page.evaluate(async () => {
    let last = scrollY, stable = 0;
    while (stable < 3) {
      await new Promise(resolve => setTimeout(resolve, 90));
      stable = scrollY === last ? stable + 1 : 0;
      last = scrollY;
    }
  });
  await progress(page, 0);
  const selectors = [2, 0, 1].map(i => '[data-story-step="' + i + '"]');
  for (const selector of selectors) {
    const target = await box(page, selector);
    await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
  }
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '1' && document.querySelector('[data-story-step="1"]').getAttribute('aria-pressed') === 'true');
  await page.waitForTimeout(650);
  assert.equal(await page.locator('#focus-film').getAttribute('data-chapter'), '1', 'the final tap must win');

  const watch = '#focus-film [data-story-watch]';
  const button = await box(page, watch);
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: button.x + button.width / 2, y: button.y + button.height / 2, id: 1 }]
  });
  await page.waitForFunction(selector => {
    const transform = new DOMMatrixReadOnly(getComputedStyle(document.querySelector(selector)).transform);
    return transform.a > 1.007 && transform.d < .99;
  }, watch + ' .jelly-button-skin');
  assert.deepEqual(await box(page, watch), button, 'compress only the skin, never the hit target');
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.querySelector('#film-video-dialog').open);
  await page.waitForFunction(selector => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(document.querySelector(selector)).transform);
    return Math.abs(matrix.a - 1) < .002 && Math.abs(matrix.d - 1) < .002;
  }, watch + ' .jelly-button-skin');
  await page.locator('[data-story-close]').click();
  await session.detach();
  await noRecords(page);
}

try {
  for (const locale of ['zh', 'en']) {
    const { context, page } = await create(locale, { isMobile: true, hasTouch: true });
    for (const [width, height] of [[667, 375], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await open(page);
      for (const [value, chapter] of [[0,0], [.55,1], [.77,2], [0,0]]) {
        await progress(page, value);
        assert.equal(await page.locator('#focus-film').getAttribute('data-chapter'), String(chapter));
        await page.waitForFunction(() => document.querySelector('#focus-film').dataset.scene === 'ready');
        await reachable(page, '#focus-film [data-action="train"]');
        await reachable(page, '#focus-film [data-story-watch]');
        await reachable(page, '[data-story-step="' + chapter + '"]');
        const visual = await box(page, '.film-deck');
        assert.ok(visual.width >= 180 && visual.height >= 130 && visual.bottom <= height, 'landscape specimen must fit on the screen');
        await shot(page, `landscape-${locale}-${width}-${chapter}`);
      }
      await noRecords(page);
      layouts.push({ locale, width, height, orientation: 'landscape', passed: true });
    }
    await context.close();
  }
  console.log('four touch landscape layouts passed');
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
    for (const selector of ['[data-action="train"]','[data-story-watch]','[data-story-step="2"]',
      '[data-action="quick"]','[data-action="assess"]','#open-tour','#specimen-credit']) {
      await reachable(touch.page, '#focus-film ' + selector);
    }
    const target = await box(touch.page, '[data-story-step="2"]');
    await touch.page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
    await touch.page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
    await noRecords(touch.page);
    layouts.push({ locale: 'zh', width, height, touch: true, passed: true });
    if (width === 390 && height === 844 && delivery) {
      for (const [value, name] of [[.08, 'fibers'], [.63, 'neuron'], [.77, 'tracking']]) {
        await progress(touch.page, value);
        await touch.page.waitForFunction(() => document.querySelector('#focus-film').dataset.scene === 'ready');
        await touch.page.screenshot({ path: fileURLToPath(new URL('home-' + name + '-mobile.png', delivery)), animations: 'disabled' });
      }
    }
    if (height === 568) await shot(touch.page, 'small-phone-touch');
    if (height <= 667) for (const [value, chapter] of [[.1, 0], [.5, 1], [.9, 2]]) {
      await progress(touch.page, value);
      await reachable(touch.page, '#focus-film [data-action="train"]');
      await shot(touch.page, `touch-${width}-${height}-chapter-${chapter}`);
    }
  }
  await open(touch.page);
  await checkDeck(touch.page, touch.context);
  console.log('stack geometry, live touch scrolling, rapid topic selection and button response passed');
  await touch.context.close();

  const { context, page } = await create();
  const videoRequests = [];
  page.on('request', request => { if (request.url().includes('/media/focus-demo.mp4')) videoRequests.push(request.url()); });
  await open(page);
  for (const [value, chapter] of [[.1, '0'], [.5, '1'], [.9, '2'], [.1, '0']]) {
    await progress(page, value);
    assert.equal(await page.locator('#focus-film').getAttribute('data-chapter'), chapter);
    await reachable(page, '#focus-film [data-action="train"]');
    // The canvas blends with the backdrop, so compare the two frames after its color settles.
    await page.locator('.film-pin').evaluate(pin => Promise.all(pin.getAnimations().map(animation => animation.finished)));
    const canvas = await page.locator('#film-canvas').screenshot();
    const hash = createHash('sha256').update(canvas).digest('hex');
    frames.push({ value, chapter, hash });
    await shot(page, `mobile-chapter-${chapter}${frames.length === 4 ? '-reverse' : ''}`);
  }
  assert.notEqual(frames[0].hash, frames[1].hash, 'the rendered scene must change on scroll');
  assert.notEqual(frames[1].hash, frames[2].hash, 'visual tracking must render a distinct scene');
  assert.equal(frames[0].hash, frames[3].hash, 'reversing the scroll must restore the same frame');
  const heightBeforeEstimate = (await box(page, '#focus-film')).height;
  await page.evaluate(() => {
    navigator.connection.effectiveType = '3g';
    navigator.connection.dispatchEvent(new Event('change'));
  });
  assert.equal((await box(page, '#focus-film')).height, heightBeforeEstimate, 'a changing speed estimate must not collapse the active story');
  await page.evaluate(() => { navigator.connection.effectiveType = '4g'; });
  assert.equal(videoRequests.length, 0, 'the video may only be fetched after pressing play');
  await page.locator('[data-story-step="2"]').click();
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
  await page.locator('[data-story-step="0"]').click();
  await page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '0');
  assert.match(await page.locator('#film-title').innerText(), /From structure\s+to focus/i);
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('#landing .lang-toggle').count(), 0);

  const watch = page.locator('#focus-film [data-story-watch]');
  await watch.click();
  await page.waitForFunction(() => document.querySelector('#focus-demo-video').currentTime > .3);
  assert.equal(await page.locator('#film-video-dialog').evaluate(dialog => dialog.open), true);
  const metadata = await page.locator('#focus-demo-video').evaluate(video => ({ duration: video.duration, width: video.videoWidth, height: video.videoHeight, type: video.currentSrc }));
  assert.ok(metadata.duration >= 11.5 && metadata.duration < 13);
  assert.equal(metadata.width, 960);
  assert.equal(await page.locator('#focus-demo-video').evaluate(video => [...video.textTracks].find(track => track.mode === 'showing')?.language), 'en');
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
  assert.match(await reduced.page.locator('[data-card="2"] .film-poster').getAttribute('src'), /focus-tracking\.webp/);
  await shot(reduced.page, 'reduced-motion');
  await noRecords(reduced.page);
  await reduced.context.close();

  const fallback = await create('zh', {}, true);
  await open(fallback.page);
  assert.equal(await fallback.page.locator('#focus-film').getAttribute('data-scene'), 'fallback');
  await fallback.page.locator('[data-story-step="2"]').click();
  await fallback.page.waitForFunction(() => document.querySelector('#focus-film').dataset.chapter === '2');
  assert.match(await fallback.page.locator('[data-card="2"] .film-poster').getAttribute('src'), /focus-tracking\.webp/);
  await shot(fallback.page, 'webgl-fallback');
  await fallback.page.locator('#focus-film [data-story-watch]').click();
  await fallback.page.waitForFunction(() => document.querySelector('#focus-demo-video').currentTime > .3);
  await fallback.page.locator('[data-story-close]').click();
  await noRecords(fallback.page);
  await fallback.context.close();

  const slow = await create('zh', {}, false, true);
  const expensive = [];
  slow.page.on('request', request => {
    if (/film-scene\.js|\/media\/neuron\.json|focus-demo\.mp4/.test(request.url())) expensive.push(request.url());
  });
  await open(slow.page);
  for (const [index, name] of ['fibers', 'neuron', 'tracking'].entries()) {
    await slow.page.locator('[data-story-step="' + index + '"]').click();
    await slow.page.waitForFunction(index => document.querySelector('#focus-film').dataset.chapter === String(index), index);
    const poster = slow.page.locator('[data-card="' + index + '"] .film-poster');
    assert.ok((await poster.getAttribute('src')).includes('focus-' + name + '.webp'));
    assert.ok(await poster.evaluate(async image => { await image.decode(); return image.naturalWidth > 0; }));
  }
  assert.deepEqual(expensive, [], 'data saver mode must not request a model, video or WebGL scene');
  await noRecords(slow.page);
  await slow.context.close();

  const pending = await create(null);
  let releaseScene;
  const hold = new Promise(resolve => { releaseScene = resolve; });
  const requested = pending.page.waitForRequest('**/film-scene.js*');
  await pending.page.route('**/film-scene.js*', async route => {
    await hold;
    await route.continue();
  });
  await pending.page.goto(base + '/#home', { waitUntil: 'domcontentloaded' });
  await requested;
  const cover = pending.page.locator('[data-card="0"] .film-poster');
  assert.match(await cover.getAttribute('src'), /focus-fibers\.webp/);
  await cover.evaluate(image => image.decode());
  assert.equal(await cover.isVisible(), true);
  assert.equal(await cover.evaluate(image => getComputedStyle(image).opacity), '1');
  const beforeLoad = await box(pending.page, '.film-deck');
  releaseScene();
  await pending.page.waitForFunction(() => document.querySelector('#focus-film').dataset.scene === 'ready');
  assert.deepEqual(await box(pending.page, '.film-deck'), beforeLoad, 'first paint and model must occupy the same space');
  await noRecords(pending.page);
  await pending.context.close();

  const noJS = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 568 } });
  const staticPage = await noJS.newPage();
  await staticPage.goto(base);
  assert.equal(await staticPage.locator('html').getAttribute('lang'), 'en');
  assert.doesNotMatch(await staticPage.locator('body').innerText(), /\p{Script=Han}/u);
  const staticPoster = staticPage.locator('[data-card="0"] .film-poster');
  await staticPoster.evaluate(img => img.decode());
  assert.ok(await staticPoster.isVisible(), 'HTML and CSS alone must show the first exhibit');
  const staticDeck = await deckGeometry(staticPage);
  assert.ok(staticDeck.bounds.height >= 120 && staticDeck.rearEdges.every(edge => edge.visible));
  await noJS.close();

  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  const result = { passed: true, chrome: browser.version(), layouts, frames, video: metadata, tests: '15 responsive and touch layouts; two exposed eight-pixel rims, incoming card overlap, 96% retreat and bounded poster parallax; stable hitbox on touch compression and release; live slow and fast touch scroll, reversal and repeated selection; shared canvas and English with a saved legacy language; click-only film, captions, seeking and HTTP range; route and visibility cleanup; static HTML cover, reduced motion, data saver and no-WebGL fallbacks; no presentation records; scored-round smoke test' };
  await writeFile(new URL('report.json', output), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  console.error('Home film check failed:', error.message);
  for (const context of contexts) for (const page of context.pages()) {
    if (!page.isClosed()) { await shot(page, 'failure').catch(() => {}); console.error(JSON.stringify(await page.evaluate(() => ({ route: document.body.dataset.page, film: document.querySelector('#focus-film')?.dataset, errors: document.querySelector('.film-video-status')?.textContent })).catch(() => ({})))); }
  }
  throw error;
} finally { await browser.close(); }
