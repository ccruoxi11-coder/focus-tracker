import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
const visible = html.replace(/\sstyle="[^"]*"/g, '');
const forbidden = [/120\s*\+/, /(^|[^\d])40\s*%/, /(^|[^\d])52\s*%/, /(^|[^\d])99\s*%/, /NASA/, /曼联/, /Manchester United/, /68\s*cm/, /官方等值/, /兼容/];

test('the product home leads into the existing trainer', () => {
  assert.match(html, /id="landing"/);
  assert.match(html, /data-action="train"/);
  assert.match(html, /data-action="quick"/);
  assert.match(html, /data-action="assess"/);
  assert.match(html, /data-page="history"/);
  assert.match(html, /data-page="plan"/);
  assert.match(html, /data-page="guide"/);
  assert.match(app, /home: '产品介绍'/);
  assert.match(app, /normalizeRoute\(location\.hash\.slice\(1\)\)/);
  assert.match(app, /setShell\(next !== 'home'\)/);
  assert.match(app, /count\(summary\.accuracy\)/);
  assert.match(app, /count\(trial\.hits\)/);
  assert.match(app, /count\(settings\.targets\)/);
  assert.match(app, /count\(geometry\.width\)/);
  assert.match(app, /safeFilename\(result\.id\)/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /src="\.\/boot\.js/);
  assert.doesNotMatch(html, /<script>\s*\(function/);
});

test('the visible home does not borrow another product’s statistics or claim equivalence', () => {
  for (const pattern of forbidden) assert.doesNotMatch(visible, pattern);
  assert.match(html, /不是 NeuroTracker \/ NeuroTrackerX 官方分数/);
  assert.match(html, /也不能与其成绩互换/);
  assert.match(html, /不是综合认知分数/);
  assert.match(html, /可靠性、效度和常模|真人信度、效度与常模/);
});
