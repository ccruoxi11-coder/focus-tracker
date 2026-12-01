import assert from 'node:assert/strict';
import test from 'node:test';
import { clip, displayFixed, displayNumber, escapeHtml, normalizeRoute, safeFilename } from '../dist/safe.js';

test('html text from stored records cannot break out of markup', () => {
  const payload = `"><img src=x onerror=alert(1)>`;
  const escaped = escapeHtml(payload);
  assert.equal(escaped.includes('<'), false);
  assert.equal(escaped.includes('>'), false);
  assert.match(escaped, /&lt;img/);
  assert.match(escaped, /&quot;/);
  assert.equal(escapeHtml(`'</textarea>`), '&#39;&lt;/textarea&gt;');
});

test('only finite numbers are printed into the page', () => {
  assert.equal(displayNumber(12), '12');
  assert.equal(displayNumber('8'), '8');
  assert.equal(displayNumber(1.25), '1.25');
  assert.equal(displayNumber('<img src=x onerror=alert(1)>'), '—');
  assert.equal(displayNumber('12abc'), '—');
  assert.equal(displayNumber(Infinity), '—');
  assert.equal(displayNumber({ toString() { return '1'; } }), '—');
  assert.equal(displayFixed(0.8), '0.80');
  assert.equal(displayFixed('<script>'), '—');
});

test('routes stay inside the app and filenames stay local', () => {
  assert.equal(normalizeRoute(''), 'home');
  assert.equal(normalizeRoute('training'), 'training');
  assert.equal(normalizeRoute('constructor'), 'dashboard');
  assert.equal(normalizeRoute('toString'), 'dashboard');
  assert.equal(normalizeRoute('https://example.com'), 'dashboard');
  assert.equal(normalizeRoute('guide?next=https://example.com'), 'guide');
  assert.equal(normalizeRoute('../settings'), 'dashboard');
  assert.equal(safeFilename('session/../../x'), 'session-x');
  assert.equal(safeFilename('<id>'), 'id');
  assert.equal(safeFilename(''), 'record');
  assert.equal(clip('abcdef', 3), 'abc');
});
