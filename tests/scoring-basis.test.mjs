import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const guide = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
const home = html.slice(html.indexOf('id="scoring"'), html.indexOf('id="audience"'));

const approved = [
  /official NeuroTracker or NeuroTrackerX/i,
  /not interchangeable|cannot be converted/i,
  /1-up\/1-down adaptive staircase/i,
  /Levitt, 1971/,
  /speed increases (?:if all targets are correct|after an all-correct valid round) and decreases otherwise/i,
  /geometric mean of the (?:last|final) six reversal speeds/i,
  /Faubert, 2013/, /Plourde, Corbeil/, /Faubert, 2017/,
  /own (?:round counts|trial count), step sizes, starting speeds?, stopping rules and estimator/i,
  /reliability, validity and (?:population )?norms have yet to be established/i,
  /not (?:be used as )?a medical diagnosis/i
];

test('the home page states the scoring basis and points to the guide', () => {
  assert.match(html, /id="scoring"/);
  for (const pattern of approved) assert.match(home, pattern);
  assert.match(home, /speed index/);
  assert.match(home, /separate practice speed index/);
  assert.match(home, /data-page="guide"/);
});

test('the guide keeps the approved basis and separates the practice index', () => {
  const start = guide.indexOf('id="scoring-basis"');
  const section = guide.slice(start, guide.indexOf('<h2>Practice and controlled sessions</h2>', start));
  for (const pattern of approved) assert.match(section, pattern);
  assert.match(section, /practice speed index/);
  assert.match(section, /does not use staircase reversals or the final six reversal speeds/);
  assert.match(section, /1\.15 for rounds 1–5, 1\.10 for rounds 6–10 and 1\.05 thereafter/);
  assert.match(section, /geometric mean of the speeds in the latter half of valid rounds/);
  assert.match(section, /If the criteria are not met, the estimate stays empty/);
  assert.match(section, /https:\/\/doi\.org\/10\.1121\/1\.1912375/);
  assert.match(section, /https:\/\/doi\.org\/10\.1038\/srep01154/);
  assert.match(section, /https:\/\/doi\.org\/10\.1371\/journal\.pone\.0188373/);
  assert.match(section, /The Journal of the Acoustical Society of America, 49\(2B\), 467–477/);
  assert.match(section, /Scientific Reports, 3, 1154/);
  assert.match(section, /PLoS ONE, 12\(12\), e0188373/);
  assert.doesNotMatch(section, /68\s*cm|official equivalence|scores are interchangeable/);
});
