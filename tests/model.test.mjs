import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, defaultData, normalizeSettings, loadData, saveData, makeId,
  appendSession, upsertSession, adjustSpeed, summarizeSession, sessionSummary, getStats, getPlan, dateKey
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

function versionedSession(overrides = {}) {
  return session({
    completed: true,
    mode: 'practice',
    protocolVersion: 'mot-v2',
    scoringVersion: 'practice-v2',
    comparisonKey: 'practice-v2:4:20:8:0.8:screen-a',
    quality: { comparable: true, interrupted: false },
    ...overrides
  });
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
  const truncated = memoryStorage('');
  assert.throws(() => loadData(truncated), /preserve the original records/i);
  assert.equal(truncated.writes, 0);
  const bad = memoryStorage('{not valid');
  assert.throws(() => loadData(bad), /preserve the original records/i);
  assert.equal(bad.writes, 0);
  assert.equal(bad.value, '{not valid');
  for (const value of [{ version: 2 }, { sessions: {} }, { sessions: [null] }, { plan: { startDate: '2026-02-30' } }]) {
    const storage = memoryStorage(JSON.stringify(value));
    assert.throws(() => loadData(storage));
    assert.equal(storage.writes, 0);
  }
  assert.throws(() => loadData({ getItem() { throw new Error('blocked'); } }), /storage permissions/i);
});

test('save failures preserve caller state and append rereads records and is idempotent', () => {
  const original = defaultData();
  assert.throws(() => saveData(original, { setItem() { throw new Error('quota'); } }), /Save failed/i);
  assert.deepEqual(original.sessions, []);
  const storage = memoryStorage();
  const first = session();
  appendSession(first, storage);
  const second = session();
  appendSession(second, storage);
  appendSession(first, storage);
  assert.deepEqual(loadData(storage).sessions.map(value => value.id), [first.id, second.id]);
  assert.throws(() => appendSession({}, storage), /session ID/i);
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
  assert.deepEqual(summarizeSession(rounds), { score: 2, accuracy: 50, totalTrials: 4, correctTrials: 2, peakSpeed: 4, totalHits: 13, totalTargets: 16, rawTrials: 4, invalidTrials: 0, pendingTrials: 0, hitRate: 81 });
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
  assert.match(second.phase.detail, /optional/i);
  assert.equal(getPlan(data, new Date('2026-03-02T12:00:00')).phase.index, 3);
  const completed = getPlan(data, new Date('2026-04-01T12:00:00'));
  assert.equal(completed.day, 90);
  assert.equal(completed.week, 13);
  assert.equal(completed.elapsedDone, true);
  assert.ok(completed.reviews.every(value => value.due));
});

test('v1 storage preserves legacy sessions and new top-level state without migrating records', () => {
  const legacy = session({ summary: { score: 0.731, totalTrials: 20 }, note: '原始备注' });
  const source = {
    ...defaultData(),
    sessions: [legacy],
    calibration: { id: 'screen-a', distanceCm: 60, valid: false },
    trainingMode: 'assessment',
    activeSession: { id: 'checkpoint-a', round: 3, status: 'running' }
  };
  const storage = memoryStorage(JSON.stringify(source));
  const reloaded = loadData(storage);
  assert.equal(STORAGE_KEY, 'focus-tracker.v1');
  assert.equal(reloaded.version, 1);
  assert.deepEqual(reloaded, source);
  assert.equal(storage.writes, 0);
  saveData(reloaded, storage);
  assert.deepEqual(JSON.parse(storage.value), source);
  assert.equal(reloaded.sessions[0].summary.score, 0.731);
  assert.equal(sessionSummary(reloaded.sessions[0]).score, 0.731);
  assert.equal(getStats(reloaded).lastScore, 0.731);
});

test('invalid attempts do not enter practice scoring, answer accuracy or hit rate', () => {
  const answer = (speed, correct, hits) => ({ speed, correct, hits, targetCount: 4 });
  const trials = [
    answer(0.5, true, 4),
    { valid: false, reason: 'hidden', speed: 4, correct: false, hits: 0, targetCount: 4 },
    { valid: true, reason: 'no-response', speed: 4 },
    answer(2, false, 2),
    answer(2, true, 4)
  ];
  const before = JSON.stringify(trials);
  assert.deepEqual(summarizeSession(trials), {
    score: 2, accuracy: 67, totalTrials: 3, correctTrials: 2, peakSpeed: 2,
    totalHits: 10, totalTargets: 12, hitRate: 83, rawTrials: 5, invalidTrials: 1, pendingTrials: 1
  });
  assert.equal(JSON.stringify(trials), before);
  const empty = summarizeSession([{ valid: false, reason: 'fps' }, { correct: null, speed: 0.8 }]);
  assert.equal(empty.score, null);
  assert.equal(empty.totalTrials, 0);
  assert.equal(empty.rawTrials, 2);
  assert.equal(empty.invalidTrials, 1);
  assert.equal(empty.pendingTrials, 1);
  assert.equal(empty.hitRate, 0);
  assert.throws(() => summarizeSession([{ valid: true, correct: false, speed: NaN, hits: 0, targetCount: 4 }]));
});

test('a newly started pending attempt is distinct from an explicitly invalid attempt', () => {
  const pending = { valid: null, status: 'running', correct: null, hits: null, speed: 0.8, targetCount: 4 };
  const start = summarizeSession([pending]);
  assert.equal(start.rawTrials, 1);
  assert.equal(start.totalTrials, 0);
  assert.equal(start.pendingTrials, 1);
  assert.equal(start.invalidTrials, 0);
  assert.equal(start.score, null);

  const legacy = { speed: 0.8, correct: true, hits: 4, targetCount: 4 };
  const result = summarizeSession([
    legacy,
    pending,
    { ...legacy, status: 'invalid' },
    { ...legacy, invalidReason: 'frame_gap' },
    { ...pending, valid: false },
    { ...pending, status: 'waiting' }
  ]);
  assert.equal(result.rawTrials, 6);
  assert.equal(result.totalTrials, 1);
  assert.equal(result.invalidTrials, 3);
  assert.equal(result.pendingTrials, 2);
  assert.equal(result.score, 0.8);
  assert.equal(result.accuracy, 100);
  assert.equal(result.hitRate, 100);
});

test('practice history uses the same exclusions as the exported rounds', () => {
  const answered = { speed: 1, correct: true, hits: 4, targetCount: 4 };
  const result = summarizeSession([
    answered,
    { ...answered, speed: 2, invalid: true },
    { ...answered, speed: 2, quality: { valid: false } },
    { ...answered, speed: 3, valid: null },
    { ...answered, speed: 3, status: 'pending' }
  ]);
  assert.equal(result.totalTrials, 1);
  assert.equal(result.invalidTrials, 2);
  assert.equal(result.pendingTrials, 2);
  assert.equal(result.score, 1);
});

test('an assessment null threshold is authoritative and never falls back to a practice index', () => {
  const record = versionedSession({
    mode: 'assessment',
    scoringVersion: 'threshold-v2',
    comparisonKey: 'assessment:screen-a',
    summary: { ...summarizeSession(session().trials), score: null, stable: false, reason: 'insufficient-reversals' }
  });
  assert.equal(sessionSummary(record).score, null);
  assert.equal(sessionSummary(record).stable, false);
  const data = { ...defaultData(), sessions: [record] };
  const stats = getStats(data, { comparisonKey: record.comparisonKey });
  assert.equal(stats.totalSessions, 1);
  assert.equal(stats.assessmentSessions, 1);
  assert.equal(stats.practiceSessions, 0);
  assert.equal(stats.coreSessions, 0);
  assert.equal(stats.lastScore, null);
  assert.equal(stats.bestScore, null);
  assert.equal(stats.latestGroup, null);
  assert.deepEqual(stats.trend, []);
  const estimated = { ...record, summary: { ...record.summary, score: 1.731, stable: true } };
  assert.equal(sessionSummary(estimated).score, 1.731);
  const summary = sessionSummary(estimated);
  summary.score = 99;
  assert.equal(estimated.summary.score, 1.731);
  assert.equal(getStats({ ...data, sessions: [estimated] }, { comparisonKey: record.comparisonKey }).lastScore, 1.731);
  for (const disqualified of [
    { ...estimated, summary: { ...estimated.summary, stable: false } },
    { ...estimated, quality: { comparable: false } },
    { ...estimated, completed: false }
  ]) {
    const displayed = sessionSummary(disqualified);
    assert.equal(displayed.score, null);
    assert.equal(displayed.speedEstimate, null);
    assert.equal(displayed.stable, false);
    assert.equal(getStats({ ...data, sessions: [disqualified] }, { comparisonKey: record.comparisonKey }).lastScore, null);
    assert.equal(disqualified.summary.score, 1.731, 'the original backup retains the saved value');
  }
  for (const invalid of [undefined, { score: -1, totalTrials: 20 }, { score: 0.8, totalTrials: 2.5 }, { totalTrials: 20 }]) {
    assert.equal(sessionSummary({ ...record, summary: invalid }), null);
  }
});

test('comparison keys isolate mode, protocol and scoring versions from each other and legacy scores', () => {
  const key = 'explicit-group';
  const legacy = session({ id: 'legacy', finishedAt: '2026-11-20T12:00:00' });
  const first = versionedSession({ id: 'first', comparisonKey: key, finishedAt: '2026-11-21T12:00:00' });
  const second = versionedSession({ id: 'second', comparisonKey: key, finishedAt: '2026-11-22T12:00:00' });
  const assessment = versionedSession({
    id: 'assessment', mode: 'assessment', scoringVersion: 'threshold-v2', comparisonKey: key,
    summary: { ...summarizeSession(session().trials), score: 1.6 }, finishedAt: '2026-11-23T12:00:00'
  });
  const newProtocol = versionedSession({ id: 'new-protocol', protocolVersion: 'mot-v3', comparisonKey: key, finishedAt: '2026-11-24T12:00:00' });
  const newScore = versionedSession({ id: 'new-score', scoringVersion: 'practice-v3', comparisonKey: key, finishedAt: '2026-11-25T12:00:00' });
  const data = { ...defaultData(), sessions: [legacy, first, second, assessment, newProtocol, newScore] };
  assert.deepEqual(getStats(data).trend.map(item => item.id), ['legacy']);
  assert.deepEqual(getStats(data, { comparisonKey: key, mode: 'practice', protocolVersion: 'mot-v2', scoringVersion: 'practice-v2' }).trend.map(item => item.id), ['first', 'second']);
  assert.deepEqual(getStats(data, { comparisonKey: key, mode: 'assessment' }).trend.map(item => item.id), ['assessment']);
  assert.deepEqual(getStats(data, { comparisonKey: key }).trend.map(item => item.id), ['new-score']);
  const latestGroup = getStats(data).latestGroup;
  assert.deepEqual(latestGroup, { comparisonKey: key, mode: 'practice', protocolVersion: 'mot-v2', scoringVersion: 'practice-v3' });
  assert.deepEqual(getStats(data, latestGroup).trend.map(item => item.id), ['new-score']);
  assert.deepEqual(getStats(data, { comparisonKey: undefined }).trend, []);
  assert.deepEqual(getStats(data, { comparisonKey: '' }).trend, []);
  assert.deepEqual(getStats(data, { comparisonKey: 'missing' }).trend, []);
});

test('legacy trends include a known matching starting speed and never guess missing speed', () => {
  const baseline = session({ id: 'baseline', finishedAt: '2026-11-20T12:00:00' });
  const different = session({ id: 'different', settings: { ...baseline.settings, speed: 1.2 }, finishedAt: '2026-11-21T12:00:00' });
  const unknown = session({ id: 'unknown', settings: { targets: 4, trials: 20, trackingSeconds: 8 }, finishedAt: '2026-11-22T12:00:00' });
  const noKey = versionedSession({ id: 'new-without-key', comparisonKey: undefined, finishedAt: '2026-11-23T12:00:00' });
  const data = { ...defaultData(), sessions: [baseline, different, unknown, noKey] };
  const before = JSON.stringify(data);
  assert.deepEqual(getStats(data).trend.map(item => item.id), ['baseline']);
  assert.deepEqual(getStats(data, { ...baseline.settings, speed: 1.2 }).trend.map(item => item.id), ['different']);
  assert.deepEqual(getStats(data, { ...baseline.settings, speed: undefined }).trend, []);
  assert.deepEqual(getStats(data).latestGroup, { targets: 4, trials: 20, trackingSeconds: 8, speed: 1.2 });
  assert.equal(getStats(data).totalSessions, 4);
  assert.equal(JSON.stringify(data), before);
});

test('completed sessions with noncomparable quality count as practice but do not generate score trends', () => {
  const scored = versionedSession({ id: 'scored', finishedAt: '2026-11-20T12:00:00' });
  const uncalibrated = versionedSession({
    id: 'uncalibrated', quality: { comparable: false, reason: 'no-calibration' }, finishedAt: '2026-11-21T12:00:00'
  });
  const unstable = versionedSession({
    id: 'unstable', mode: 'assessment', summary: { ...summarizeSession(session().trials), score: null }, finishedAt: '2026-11-22T12:00:00'
  });
  const data = { ...defaultData(), sessions: [scored, uncalibrated, unstable] };
  const stats = getStats(data, { comparisonKey: scored.comparisonKey });
  assert.equal(stats.totalSessions, 3);
  assert.equal(stats.practiceSessions, 2);
  assert.equal(stats.assessmentSessions, 1);
  assert.equal(stats.comparableSessions, 1);
  assert.equal(stats.minutes, 18);
  assert.deepEqual(stats.trend.map(item => item.id), ['scored']);
  assert.equal(stats.trend[0].quality.comparable, true);
  stats.trend[0].quality.comparable = false;
  assert.equal(scored.quality.comparable, true);
  assert.equal(stats.latestGroup.mode, 'practice');
});

test('active checkpoints and running or interrupted records stay out of completion statistics', () => {
  const complete = versionedSession({ id: 'complete' });
  const active = versionedSession({ id: 'active-reference' });
  const entries = ['active', 'running', 'paused', 'partial', 'incomplete', 'interrupted', 'pending', 'aborted', 'cancelled']
    .map(status => versionedSession({ id: status, status }));
  const data = {
    ...defaultData(), activeSession: { id: active.id },
    sessions: [complete, active, ...entries, versionedSession({ active: true }), versionedSession({ completed: false })]
  };
  assert.equal(getStats(data).totalSessions, 1);
  assert.equal(getStats(data, { comparisonKey: complete.comparisonKey }).trend.length, 1);
  data.activeSession = active.id;
  assert.equal(getStats(data).totalSessions, 1);
  assert.equal(data.sessions.length, entries.length + 4);
  const withoutId = session();
  delete withoutId.id;
  assert.equal(getStats({ ...defaultData(), sessions: [withoutId] }).totalSessions, 1, 'missing active id does not suppress legacy records');
});

test('the plan counts completed 20-round practice and legacy work while excluding assessment', () => {
  const legacy = session();
  const practice = versionedSession();
  const uncalibrated = versionedSession({ quality: { comparable: false } });
  const assessment = versionedSession({ mode: 'assessment', summary: { ...summarizeSession(session().trials), score: 1.2 } });
  const quick = versionedSession({ settings: { ...practice.settings, trials: 5 }, trials: practice.trials.slice(0, 5) });
  const partial = versionedSession({ completed: false });
  const data = { ...defaultData(), sessions: [legacy, practice, uncalibrated, assessment, quick, partial] };
  data.plan.startDate = '2026-11-23';
  const stats = getStats(data);
  assert.equal(stats.coreSessions, 3);
  assert.equal(stats.quickSessions, 1);
  const plan = getPlan(data, new Date('2026-11-25T12:00:00'));
  assert.equal(plan.completed, 3);
  assert.equal(plan.days[0].completed, 3);
  assert.equal(plan.weeks[0].completed, 3);
});

test('upsert rereads current state and replaces checkpoints by id without losing unrelated history', () => {
  const storage = memoryStorage();
  const checkpoint = versionedSession({ id: 'checkpoint', completed: false, status: 'running', trials: session().trials.slice(0, 1) });
  upsertSession(checkpoint, storage);
  const other = session({ id: 'another-tab' });
  appendSession(other, storage);
  const changed = loadData(storage);
  changed.calibration = { id: 'screen-b', valid: true };
  changed.trainingMode = 'practice';
  changed.activeSession = { id: checkpoint.id, round: 2 };
  changed.settings.speed = 1.2;
  saveData(changed, storage);

  const nextCheckpoint = { ...checkpoint, trials: session().trials.slice(0, 2), note: 'checkpoint-note' };
  const latest = upsertSession(nextCheckpoint, storage);
  assert.equal(latest.sessions.length, 2);
  assert.equal(latest.sessions[0].trials.length, 2);
  assert.deepEqual(latest.sessions[1], other);
  assert.equal(latest.settings.speed, 1.2);
  assert.deepEqual(latest.calibration, changed.calibration);
  assert.deepEqual(latest.activeSession, changed.activeSession);
  assert.equal(latest.trainingMode, 'practice');
  assert.equal(getStats(latest).totalSessions, 1);
  nextCheckpoint.trials[0].hits = 0;
  assert.equal(loadData(storage).sessions[0].trials[0].hits, 4);
  appendSession({ ...checkpoint, trials: [] }, storage);
  assert.equal(loadData(storage).sessions[0].trials.length, 2, 'append keeps its original no-replace semantics');

  const finished = { ...checkpoint, completed: true, status: 'completed', trials: session().trials };
  upsertSession(finished, storage);
  const cleared = loadData(storage);
  cleared.activeSession = null;
  saveData(cleared, storage);
  assert.equal(getStats(loadData(storage)).totalSessions, 2);
  assert.equal(loadData(storage).sessions.filter(record => record.id === checkpoint.id).length, 1);
  const before = storage.value;
  const failed = { getItem: storage.getItem, setItem() { throw new Error('quota'); } };
  assert.throws(() => upsertSession({ ...finished, note: 'unsaved' }, failed), /Save failed/i);
  assert.equal(storage.value, before);
  assert.throws(() => upsertSession({ id: ' ' }, storage), /session ID/i);
});
