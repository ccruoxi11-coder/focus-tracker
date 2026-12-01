import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173';
const output = new URL('../test-results/grok-sync/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const missing = [];
const policyViolations = [];
await page.exposeFunction('reportPolicyViolation', directive => policyViolations.push(directive));
await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
  window.reportPolicyViolation(event.effectiveDirective);
}));
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => { if (response.status() >= 400 && response.url().startsWith(base)) missing.push({ url: response.url(), status: response.status() }); });
const shot = name => page.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), fullPage: true });
async function home() {
  await page.goto(base + '/#home');
  await page.locator('#landing').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.body.classList.contains('is-landing') && location.hash === '#home');
}
try {
  await home();
  assert.equal(await page.locator('.app-shell').isVisible(), false);
  await shot('home-desktop');
  const colors = await page.evaluate(() => Object.fromEntries(['.landing-scoring p', '.landing-sub', '.landing-steps p', '.landing-cards p', '.film-caption'].map(selector => [selector, getComputedStyle(document.querySelector(selector)).color])));
  await page.locator('#landing [data-scroll="scoring"]').click();
  assert.ok(await page.locator('#scoring').isVisible());
  await page.locator('#scoring [data-page="guide"]').click();
  await page.locator('#scoring-basis').waitFor();
  assert.equal(await page.locator('#landing').isVisible(), false);
  await page.locator('.sidebar nav [data-page="home"]').click();
  await page.locator('#landing').waitFor({ state: 'visible' });
  for (const action of ['train', 'quick', 'assess']) {
    await home();
    await page.locator(`#landing [data-action="${action}"]`).first().click();
    await page.locator('#training-mode').waitFor();
    assert.equal(await page.locator('#training-mode').inputValue(), action === 'assess' ? 'assessment' : 'practice');
    if (action === 'quick') assert.equal(await page.locator('#trials').inputValue(), '5');
    await shot('entry-' + action);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await home();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await shot('home-mobile');
  for (const route of ['training', 'dashboard', 'history', 'plan', 'guide']) {
    await page.goto(base + '/#' + route);
    await page.locator('#main-content h1').waitFor();
    assert.equal(await page.locator('#landing').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, route + ' mobile overflow');
    assert.equal(await page.locator(`.sidebar nav [data-page="${route}"]`).getAttribute('aria-current'), 'page');
    await shot(route + '-mobile');
  }
  for (const path of ['/', '/sources.html']) {
    await page.goto(base + path);
    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.ok(policy.split(';').some(directive => directive.trim() === "script-src 'self'"), path);
    assert.equal(await page.locator('meta[name="referrer"]').getAttribute('content'), 'no-referrer');
    assert.equal(await page.locator('script:not([src])').count(), 0);
  }
  assert.deepEqual(policyViolations, []);
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  const report = { passed: true, chrome: browser.version(), tests: 'home visibility, scoring navigation, three training entries, selected navigation, six mobile pages, both document policies, no policy violations, missing resources or script errors', colors };
  await writeFile(new URL('report.json', output), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} catch (error) { await shot('failure').catch(() => {}); throw error; }
finally { await browser.close(); }
