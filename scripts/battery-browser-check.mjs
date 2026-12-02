// Run against the local static server (npm start). Each check uses a fresh browser profile.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:' + (process.env.FOCUS_LAB_PORT || '4173');
const app = new URL('battery/index.html', base.replace(/\/?$/, '/')).href;
const browser = await chromium.launch({headless: true, ...(process.env.BROWSER_PATH ? {executablePath: process.env.BROWSER_PATH} : {})});
const context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true});
const page = await context.newPage();
page.setDefaultTimeout(5000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => {
  if (response.url().includes('/battery/') && response.status() >= 400) errors.push(response.status() + ' ' + response.url());
});

const records = () => page.evaluate(() => Object.keys(localStorage)
  .filter(key => key.startsWith('focuslab.battery.v1.'))
  .map(key => JSON.parse(localStorage.getItem(key))));
const advance = ms => page.clock.runFor(ms);
const click = locator => locator.click({force: true});

async function completeTracking() {
  for (let i = 0; i < 3; i++) {
    const targets = await page.locator('.ex-disc').evaluateAll(nodes => nodes.flatMap((node, id) => node.classList.contains('ex-target') ? [id] : []));
    assert.equal(targets.length, 5, 'five of ten highlighted at cue onset');
    await advance(9250);
    assert.equal(await page.locator('.ex-pick').count(), 10);
    for (const id of targets) await page.keyboard.press(String((id + 1) % 10));
    await click(page.locator('.ex-confirm'));
  }
}

async function completeEnumeration() {
  for (let i = 0; i < 10; i++) {
    await advance(2200);
    const slider = page.getByRole('slider');
    await slider.press('Home');
    for (let j = 0; j < 6; j++) await slider.press('ArrowRight');
    assert.equal(await slider.inputValue(), '7');
    await page.keyboard.press('Enter');
  }
}

async function completeLoadBlindness() {
  for (let i = 0; i < 8; i++) {
    await advance(3100);
    await page.keyboard.press('h');
    await page.keyboard.press('1');
  }
}

async function completeSwitching() {
  for (let i = 0; i < 17; i++) {
    await advance(1800);
    const digit = Number(await page.locator('.ex-cue-digit').innerText());
    assert.ok(digit > 0 && digit !== 5);
    const parity = await page.locator('.ex-parity').count();
    await page.keyboard.press((parity ? digit % 2 === 1 : digit < 5) ? 'f' : 'j');
  }
  await advance(1050);
}

async function completeSequences() {
  for (let i = 0; i < 5; i++) {
    await advance(1010);
    const flashed = [];
    while (await page.locator('.ex-lit').count()) {
      flashed.push(await page.locator('.ex-cell').evaluateAll(cells => cells.findIndex(cell => cell.classList.contains('ex-lit'))));
      assert.ok(flashed.length <= 8, 'at most eight flashes');
      await advance(900);
    }
    assert.ok(flashed.length >= 4);
    for (const id of flashed) await page.locator('.ex-cell').nth(id).tap({force: true});
    const confirm = page.locator('.ex-confirm');
    assert.equal(await confirm.isEnabled(), true);
    await click(page.getByRole('button', {name:'Undo'}));
    assert.equal(await confirm.isEnabled(), false);
    await page.locator('.ex-cell').nth(flashed.at(-1)).tap({force: true});
    await click(confirm);
  }
}

async function completeScenes() {
  const seen = new Set();
  // Local scene images load on the browser's network clock before the first trial.
  await page.locator('[aria-label="Fixation"]').waitFor({state: 'attached'});
  for (let i = 0; i < 32; i++) {
    const response = page.getByRole('button', {name: /Seen before/i});
    for (let j = 0; j < 20 && !(await response.count()); j++) await advance(125);
    assert.equal(await response.count(), 1, 'room response window');
    const image = page.getByRole('img', {name:'Interior scene'});
    const src = await image.getAttribute('src');
    assert.ok(await image.evaluate(node => node.complete && node.naturalWidth > 0));
    if (seen.has(src)) await page.keyboard.press('j');
    seen.add(src);
    await advance(1050);
  }
  assert.equal(seen.size, 22);
}

const checks = [
  ['tracking-2d', 3, completeTracking, rows => assert.ok(rows.every(r => r.correct && r.targetsFound === 5))],
  ['enumeration', 10, completeEnumeration, rows => assert.equal(rows.filter(r => r.correct).length, 2)],
  ['load-blindness', 8, completeLoadBlindness, rows => assert.equal(rows.filter(r => r.correct === null).length, 4)],
  ['go-no-go', 6, () => advance(62000), rows => {
    assert.equal(rows.filter(r => r.correct).length, 3);
    assert.ok(rows.every(r => r.response === 'withhold'));
  }],
  ['task-switching', 17, completeSwitching, rows => assert.ok(rows.every(r => r.correct && r.rtMs >= 0))],
  ['working-memory', 5, completeSequences, rows => assert.ok(rows.every(r => r.correct))],
  ['memorability', 32, completeScenes, rows => {
    assert.ok(rows.every(r => r.correct));
    assert.equal(rows.filter(r => r.response === 'repeat').length, 10);
  }]
];

try {
  await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto(app);
  await page.evaluate(() => localStorage.setItem('focus-tracker.v1', '{"sessions":[]}'));
  for (const [id, count, exercise, validate] of checks) {
    await page.goto(app + '#task/' + id);
    await click(page.locator('#start'));
    await exercise();
    await page.getByRole('heading', {level: 1, name:'Practice result'}).waitFor();
    const stored = (await records()).filter(item => item.taskId === id);
    assert.equal(stored.length, 1, id + ' saved once');
    assert.equal(stored[0].trials.length, count, id + ' trial count');
    assert.ok(stored[0].metrics.length > 0, id + ' metrics');
    validate(stored[0].trials);
    console.log('PASS', id, count + ' trials');
  }
  await click(page.locator('main a[href="#history"]').first());
  await page.reload();
  assert.equal(new URL(page.url()).hash, '#history');
  assert.equal((await records()).length, checks.length);
  for (const item of await records()) {
    const deepLink = page.locator('main a[href="#result/' + item.id + '"]');
    assert.equal(await deepLink.count(), 1, item.taskId + ' listed in history');
  }
  const first = (await records())[0];
  await click(page.locator('main a[href="#result/' + first.id + '"]'));
  await page.getByRole('heading', {name:'Practice result'}).waitFor();
  const exportEvent = page.waitForEvent('download');
  await click(page.getByRole('button', {name:'Download trial data'}));
  const download = await exportEvent;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString('utf8')), first, 'export matches persisted record');
  await page.goBack();
  await page.getByRole('heading', {name:'Practice history'}).waitFor();
  await page.goto(app + '#task/tracking-2d');
  await click(page.locator('#start'));
  await advance(1400);
  await click(page.locator('#stop'));
  await advance(10000);
  assert.equal(await page.locator('.ex-pick').count(), 0, 'stopped motion must not reach recall');
  assert.equal((await records()).length, checks.length, 'stopping must not append a result');
  assert.equal(await page.evaluate(() => localStorage.getItem('focus-tracker.v1')), '{"sessions":[]}', 'training history is isolated');
  await click(page.getByRole('link', {name:'3D trainer'}));
  await page.locator('#start-button').waitFor({state:'attached'});
  assert.equal(new URL(page.url()).hash, '#training', 'return to the existing trainer');
  assert.deepEqual(errors, []);
  console.log('PASS history, export, interrupted run, isolated storage, and return to 3D training');
} finally {
  await browser.close();
}
