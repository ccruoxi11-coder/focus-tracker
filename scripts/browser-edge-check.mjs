import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
try {
  await page.goto('http://127.0.0.1:4173/#training');
  await page.locator('#start-button').click();
  await page.waitForTimeout(2700);
  assert.match(await page.locator('#phase-label').textContent(), /持续追踪/);
  const first = await page.locator('canvas').screenshot();
  await page.waitForTimeout(500);
  const second = await page.locator('canvas').screenshot();
  assert.equal(first.equals(second), false, 'scene must move in real time');
  await page.locator('#fullscreen-button').click();
  assert.equal(await page.evaluate(() => document.fullscreenElement?.id), 'training-surface');
  const confirmBox = await page.locator('#submit-button').boundingBox();
  assert.ok(confirmBox.y >= 0 && confirmBox.y + confirmBox.height <= 844, 'confirm control stays in full-screen viewport');
  await page.evaluate(() => document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await page.getByRole('heading', { name: '训练画面已中断' }).waitFor();
  assert.equal(await page.locator('#phase-label').textContent(), '练习已暂停');
  assert.equal(await page.locator('#pause-button').isDisabled(), true);
  await page.waitForTimeout(8500);
  assert.equal(await page.locator('#phase-label').textContent(), '练习已暂停');
  assert.equal(await page.locator('#submit-button').isDisabled(), true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('focus-tracker.v1')).sessions.length), 0);
  console.log(JSON.stringify({ passed: true, tested: 'real-time movement, mobile full-screen controls, rendering interruption freezes trial without recording result' }));
} finally { await browser.close(); }
