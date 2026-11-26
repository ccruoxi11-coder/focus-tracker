import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, defaultData, normalizeSettings, loadData, saveData, makeId,
  appendSession, adjustSpeed, summarizeSession, getStats, getPlan, dateKey
} from '../dist/model.js';

function memoryStorage(value = null) {
  let saved = value;
  let writes = 0;
  return {
    getItem(key) { assert.equal(key, STORAGE_KEY); return saved; },
    setItem(key, value) { assert.equal(key, STORAGE_KEY); saved = value; writes += 1; },
    get value() { return saved; },
    get writes() { return writes; }
  };
}

function session(overrides = {}) {
  return {
    id: makeId(),
    finishedAt: '2026-11-23T12:00:00',
    durationSeconds: 360,
    settings: { targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 },
    trials: Array.from({ length: 20 }, () => ({ speed: 0.8, correct: true, hits: 4, targetCount: 4 })),
    ...overrides
  };
}

test('new browser data has no invented results and a local start date', () => {
  const storage = memoryStorage();
  const result = loadData(storage);
  assert.equal(result.plan.startDate, dateKey());
  assert.equal(result.plan.weeklyGoal, 6);
  assert.deepEqual(result.sessions, []);
  assert.equal(storage.writes, 0);
  assert.equal(getStats(result).lastScore, null);
  assert.equal(getStats(result).bestScore, null);
});

test('settings accept form numbers but reject unsupported or non-finite values', () => {
  assert.deepEqual(normalizeSettings({ targets: '3', trials: '5', speed: '1.2', trackingSeconds: '12' }), { targets: 3, trials: 5, speed: 1.2, trackingSeconds: 12 });
  const base = defaultData().settings;
  for (const patch of [{ targets: 1 }, { targets: 2.5 }, { trials: 10 }, { speed: 0 }, { speed: Infinity }, { speed: '' }, { trackingSeconds: 7 }, { targets: null }, { trials: true }]) {
    assert.throws(() => normalizeSettings({ ...base, ...patch }));
  }
});

test('legacy records gain defaults while original results are preserved without a read write', () => {
  const legacy = { settings: { speed: 1.2 }, sessions: [session()], note: '保留扩展内容' };
  const storage = memoryStorage(JSON.stringify(legacy));
  const result = loadData(storage);
  assert.equal(result.version, 1);
  assert.equal(result.settings.speed, 1.2);
  assert.equal(result.settings.targets, 4);
  assert.deepEqual(result.sessions, legacy.sessions);
  assert.equal(result.note, legacy.note);
  assert.equal(storage.writes, 0);
  result.sessions.length = 0;
  assert.equal(loadData(storage).sessions.length, 1);
});

test('malformed storage is surfaced and never reset or overwritten', () => {
  const bad = memoryStorage('{not valid');
  assert.throws(() => loadData(bad), /保留原记录/);
  assert.equal(bad.writes, 0);
  assert.equal(bad.value, '{not valid');
  for (const value of [{ version: 2 }, { sessions: {} }, { sessions: [null] }, { plan: { startDate: '2026-02-30' } }]) {
    const storage = memoryStorage(JSON.stringify(value));
    assert.throws(() => loadData(storage));
    assert.equal(storage.writes, 0);
  }
  assert.throws(() => loadData({ getItem() { throw new Error('blocked'); } }), /存储权限/);
});

test('save failures preserve caller state and append rereads records and is idempotent', () => {
  const original = defaultData();
  assert.throws(() => saveData(original, { setItem() { throw new Error('quota'); } }), /保存失败/);
  assert.deepEqual(original.sessions, []);
  const storage = memoryStorage();
  const first = session();
  appendSession(first, storage);
  const second = session();
  appendSession(second, storage);
  appendSession(first, storage);
  assert.deepEqual(loadData(storage).sessions.map(value => value.id), [first.id, second.id]);
  assert.throws(() => appendSession({}, storage), /编号/);
});

test('adaptation uses progressively smaller reversible steps with supported bounds', () => {
  assert.equal(adjustSpeed(1, true, 0), 1.15);
  assert.equal(adjustSpeed(1, false, 4), 0.87);
  assert.equal(adjustSpeed(1, true, 5), 1.1);
  assert.equal(adjustSpeed(1, true, 10), 1.05);
  assert.equal(adjustSpeed(4, true, 0), 4);
  assert.equal(adjustSpeed(0.1, false, 0), 0.1);
  assert.throws(() => adjustSpeed(1, 'yes', 1));
  assert.throws(() => adjustSpeed(1, true, -1));
});

test('summary uses latter-half geometric speed and full-round correctness', () => {
  const rounds = [
    { speed: 0.2, correct: true, hits: 4, targetCount: 4 },
    { speed: 0.5, correct: false, hits: 3, targetCount: 4 },
    { speed: 1, correct: true, hits: 4, targetCount: 4 },
    { speed: 4, correct: false, hits: 2, targetCount: 4 }
  ];
  assert.deepEqual(summarizeSession(rounds), { score: 2, accuracy: 50, totalTrials: 4, correctTrials: 2, peakSpeed: 4, totalHits: 13, totalTargets: 16 });
  assert.equal(summarizeSession([]).score, null);
  assert.throws(() => summarizeSession([{ speed: 1, correct: false, hits: 5, targetCount: 4 }]));
});

test('stats compare the same mode, target count and tracking time without mixing quick practice', () => {
  const data = defaultData();
  data.sessions = [
    session(),
    session({ settings: { targets: 2, trials: 20, speed: 0.8, trackingSeconds: 8 }, finishedAt: '2026-11-24T12:00:00' }),
    session({ settings: { targets: 4, trials: 20, speed: 0.8, trackingSeconds: 5 }, finishedAt: '2026-11-25T12:00:00' }),
    session({ settings: { targets: 4, trials: 5, speed: 0.8, trackingSeconds: 8 }, trials: session().trials.slice(0, 5), durationSeconds: 90 }),
    session({ status: 'aborted' })
  ];
  const stats = getStats(data);
  assert.equal(stats.totalSessions, 4);
  assert.equal(stats.coreSessions, 3);
  assert.equal(stats.quickSessions, 1);
  assert.equal(stats.trend.length, 1);
  assert.equal(stats.minutes, 20);
  assert.equal(getStats(data, { targets: 2, trials: 20, trackingSeconds: 8 }).trend.length, 1);
});

test('unfinished sessions stay in history but do not count as completed practice or plan progress', () => {
  const data = defaultData();
  data.plan.startDate = '2026-11-23';
  const completed = session({ completed: true, durationSeconds: 120 });
  const partial = session({ completed: false, trials: session().trials.slice(0, 7), durationSeconds: 70 });
  const abandonedAfterLastRound = session({ completed: false, durationSeconds: 200 });
  const partialStatus = session({ status: 'partial', durationSeconds: 60 });
  data.sessions = [completed, partial, abandonedAfterLastRound, partialStatus];

  const stats = getStats(data);
  assert.equal(stats.totalSessions, 1);
  assert.equal(stats.coreSessions, 1);
  assert.equal(stats.minutes, 2);
  assert.deepEqual(stats.trend.map(entry => entry.id), [completed.id]);

  const plan = getPlan(data, new Date('2026-11-25T12:00:00'));
  assert.equal(plan.completed, 1);
  assert.equal(plan.days[0].completed, 1);
  assert.equal(plan.days[0].sessionCount, 1);
  assert.equal(plan.weeks[0].completed, 1);
  assert.equal(data.sessions.length, 4, 'unfinished sessions remain available in history');
});

test('saved history retains raw selections, response times, notes and completion state', () => {
  const storage = memoryStorage();
  const partial = session({
    completed: false,
    note: '暂停后选择稍后继续。',
    trials: [{
      speed: 0.8,
      correct: false,
      hits: 3,
      targetCount: 4,
      targets: [0, 2, 4, 7],
      selected: [0, 2, 4, 6],
      responseSeconds: 2.37
    }]
  });
  const data = defaultData();
  data.sessions = [partial];
  const saved = saveData(data, storage);
  assert.deepEqual(saved.sessions[0], partial);
  const reloaded = loadData(storage);
  assert.deepEqual(reloaded.sessions[0], partial);
  reloaded.sessions[0].trials[0].selected.length = 0;
  assert.deepEqual(loadData(storage).sessions[0].trials[0].selected, [0, 2, 4, 6]);
  assert.equal(getStats(loadData(storage)).totalSessions, 0);
});

test('weekly plan counts completed Core sessions, preserves rest days and includes 13 weeks', () => {
  const data = defaultData();
  data.plan.startDate = '2026-11-23';
  data.sessions = [session(), session(), session({ settings: { targets: 4, trials: 5, speed: 0.8, trackingSeconds: 8 }, trials: session().trials.slice(0, 5) })];
  const plan = getPlan(data, new Date('2026-11-25T12:00:00'));
  assert.equal(plan.day, 3);
  assert.equal(plan.phase.index, 1);
  assert.equal(plan.completed, 2);
  assert.equal(plan.goal, 6);
  assert.equal(plan.days[0].date, '2026-11-23');
  assert.equal(plan.days[0].completed, 2);
  assert.equal(plan.days[0].sessionCount, 3);
  assert.deepEqual(plan.days.map(value => value.planned), [true, false, true, false, true, false, false]);
  assert.equal(plan.weeks.length, 13);
  assert.equal(plan.weeks[0].completed, 2);
  assert.equal(plan.weeks[12].end, '2027-02-20');
  assert.deepEqual(plan.reviews.map(review => review.day), [30, 60, 90]);
});

test('plan phases use calendar days, support future starts and do not force a balance task', () => {
  const data = defaultData();
  data.plan.startDate = '2026-01-01';
  assert.equal(getPlan(data, new Date('2025-12-31T12:00:00')).day, 0);
  assert.equal(getPlan(data, new Date('2025-12-31T12:00:00')).started, false);
  assert.equal(getPlan(data, new Date('2026-01-30T12:00:00')).phase.index, 1);
  const second = getPlan(data, new Date('2026-01-31T12:00:00'));
  assert.equal(second.phase.index, 2);
  assert.match(second.phase.detail, /可选/);
  assert.equal(getPlan(data, new Date('2026-03-02T12:00:00')).phase.index, 3);
  const completed = getPlan(data, new Date('2026-04-01T12:00:00'));
  assert.equal(completed.day, 90);
  assert.equal(completed.week, 13);
  assert.equal(completed.elapsedDone, true);
  assert.ok(completed.reviews.every(value => value.due));
});
