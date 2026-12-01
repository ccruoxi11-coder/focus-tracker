import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
const visible = html.replace(/\sstyle="[^"]*"/g, '');
const forbidden = [/120\s*\+/, /(^|[^\d])40\s*%/, /(^|[^\d])52\s*%/, /(^|[^\d])99\s*%/, /NASA/, /Manchester United/, /68\s*cm/, /official equivalence/i, /scores are interchangeable/i];

test('the product home leads into the existing trainer', () => {
  assert.match(html, /id="landing"/);
  assert.match(html, /data-action="train"/);
  assert.match(html, /data-action="quick"/);
  assert.match(html, /data-action="assess"/);
  assert.match(html, /data-page="history"/);
  assert.match(html, /data-page="plan"/);
  assert.match(html, /data-page="guide"/);
  assert.match(app, /home: 'routeHome'/);
  assert.match(app, /location\.hash\.slice\(1\) \|\| 'home'/);
  assert.match(app, /setShell\(next !== 'home'\)/);
});

test('the visible home does not borrow another product’s statistics or claim equivalence', () => {
  for (const pattern of forbidden) assert.doesNotMatch(visible, pattern);
  assert.match(html, /not an official NeuroTracker or NeuroTrackerX score/);
  assert.match(html, /not interchangeable with those results/);
  assert.match(html, /own relative scale/);
  assert.match(html, /reliability, validity and (?:population )?norms/);
});
