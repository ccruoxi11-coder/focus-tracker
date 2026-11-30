import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const guide = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
const home = html.slice(html.indexOf('id="scoring"'), html.indexOf('id="audience"'));

const approved = [
  '不是 NeuroTracker / NeuroTrackerX 官方分数',
  '也不能与其成绩互换',
  '「一对一对」（1-up/1-down）',
  'Levitt, 1971',
  '有效试次全部选对则升速，否则降速',
  '最后 6 次反转速度的几何平均值',
  'Faubert, 2013',
  'Plourde, Corbeil',
  'Faubert, 2017',
  '具体轮数、步长、起始速度、停止规则和估计公式由本产品独立规定',
  '尚未完成本产品的真人信度、效度与常模研究',
  '不是医学诊断'
];

test('the home page states the scoring basis and points to the guide', () => {
  assert.match(html, /id="scoring"/);
  for (const phrase of approved) assert.match(home, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(home, /速度指数/);
  assert.match(home, /不是这套阈值估计/);
  assert.match(home, /data-page="guide"/);
});

test('the guide keeps the approved basis and separates the practice index', () => {
  const start = guide.indexOf('id="scoring-basis"');
  const section = guide.slice(start, guide.indexOf('<h2>日常练习与受控测评</h2>', start));
  for (const phrase of approved) assert.match(section, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(section, /练习速度指数/);
  assert.match(section, /不使用一对一对的反转记录，也不取最后 6 次反转速度的几何平均/);
  assert.match(section, /前 5 轮为 1\.15，第 6–10 轮为 1\.10，其后为 1\.05/);
  assert.match(section, /有效轮后半段速度的几何平均/);
  assert.match(section, /条件不足时估计留空/);
  assert.match(section, /https:\/\/doi\.org\/10\.1121\/1\.1912375/);
  assert.match(section, /https:\/\/doi\.org\/10\.1038\/srep01154/);
  assert.match(section, /https:\/\/doi\.org\/10\.1371\/journal\.pone\.0188373/);
  assert.match(section, /The Journal of the Acoustical Society of America, 49\(2B\), 467–477/);
  assert.match(section, /Scientific Reports, 3, 1154/);
  assert.match(section, /PLoS ONE, 12\(12\), e0188373/);
  assert.doesNotMatch(section, /68\s*cm|官方等值|兼容/);
});
