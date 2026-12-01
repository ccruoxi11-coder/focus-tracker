import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_VERSION, makeProtocol, createStaircase, advanceStaircase,
  shouldFinishAssessment, summarizeAssessment, comparisonKey,
  exportTrialTSV, exportEventTSV, exportDataDictionary
} from '../dist/protocol.js';

function attempt(state, correct, extra = {}) {
  return { speed: state.currentSpeed, correct, hits: correct ? 4 : 2, targetCount: 4, valid: true, ...extra };
}

function runObserver(respond, start = 0.8) {
  let state = createStaircase(start);
  const trials = [];
  while (!shouldFinishAssessment(state)) {
    const correct = respond(state.currentSpeed, trials.length);
    trials.push(attempt(state, correct));
    state = advanceStaircase(state, correct);
    assert.ok(trials.length <= 60);
  }
  return { state, trials, summary: summarizeAssessment(trials, state) };
}

function record(patch = {}) {
  const protocol = makeProtocol('assessment');
  return {
    id: 'record-1', appVersion: APP_VERSION, protocol,
    settings: protocol.settings, renderMode: 'perspective-3d',
    calibrationId: 'calibration-1', geometrySignature: { width: 1000, height: 600, distanceCm: 60 },
    ...patch
  };
}

test('candidate assessment freezes protocol while practice retains supported choices', () => {
  const protocol = makeProtocol('assessment', { targets: 2, trials: 5, speed: 3, trackingSeconds: 12 });
  assert.deepEqual(protocol.settings, { targets: 4, trials: 60, speed: 0.8, trackingSeconds: 8 });
  assert.equal(protocol.identifyMs, 2000);
  assert.equal(protocol.trackingMs, 8000);
  assert.equal(protocol.ballCount, 8);
  assert.equal(protocol.candidate, true);
  assert.match(protocol.version, /candidate/);
  assert.deepEqual(protocol.stopping, { minValidTrials: 30, maxValidTrials: 60, minReversals: 8, maxBoundaryHits: 3, estimateReversals: 6 });
  protocol.quality.maxFrameGapMs = 1;
  assert.equal(makeProtocol('assessment').quality.maxFrameGapMs, 250);
  const practice = makeProtocol('practice', { targets: '2', trials: '5', speed: '1.1', trackingSeconds: '12' });
  assert.deepEqual(practice.settings, { targets: 2, trials: 5, speed: 1.1, trackingSeconds: 12 });
  assert.equal(practice.identifyMs, 2500);
  assert.throws(() => makeProtocol('other'));
  assert.throws(() => makeProtocol('practice', { trials: 60 }));
  assert.throws(() => makeProtocol('practice', { speed: Infinity }));
});

test('log staircase reverses only after direction changes and shrinks by reversal count', () => {
  const initial = createStaircase(1);
  Object.freeze(initial.reversals);
  Object.freeze(initial);
  const first = advanceStaircase(initial, true);
  assert.equal(initial.currentSpeed, 1);
  assert.equal(first.currentSpeed, 1.258925);
  assert.equal(first.validTrials, 1);
  assert.equal(first.reversals.length, 0);
  assert.equal(first.lastDirection, 'up');
  const second = advanceStaircase(first, false);
  assert.deepEqual(second.reversals[0], { trial: 2, speed: first.currentSpeed, direction: 'down' });
  assert.ok(Math.abs(second.currentSpeed - 1) < 1e-5);
  assert.equal(second.lastStepLog10, 0.1);
  const third = advanceStaircase(second, true);
  assert.equal(third.reversals.length, 2);
  assert.equal(third.lastStepLog10, 0.05);
  const fourth = advanceStaircase(third, false);
  const fifth = advanceStaircase(fourth, true);
  assert.equal(fifth.reversals.length, 4);
  assert.equal(fifth.lastStepLog10, 0.025);
  assert.equal(first.reversals.length, 0);
  assert.throws(() => advanceStaircase(initial, 'correct'));
});

test('invalid or unanswered attempts do not advance, reverse, or hit bounds', () => {
  const state = advanceStaircase(createStaircase(4), true);
  const before = structuredClone(state);
  for (const next of [advanceStaircase(state, false, { valid: false }), advanceStaircase(state, null), advanceStaircase(state, undefined)]) {
    assert.deepEqual(next, before);
    assert.notEqual(next, state);
    assert.notEqual(next.reversals, state.reversals);
  }
  assert.deepEqual(state, before);
  assert.equal(state.boundaryHits, 1);
  const low = advanceStaircase(createStaircase(0.1), false);
  assert.equal(low.currentSpeed, 0.1);
  assert.equal(low.boundaryHits, 1);
});

test('assessment needs both minimum valid trials and reversals, capped at 60', () => {
  assert.equal(shouldFinishAssessment({ validTrials: 29, reversals: Array(20) }), false);
  assert.equal(shouldFinishAssessment({ validTrials: 30, reversals: Array(7) }), false);
  assert.equal(shouldFinishAssessment({ validTrials: 30, reversals: Array(8) }), true);
  assert.equal(shouldFinishAssessment({ validTrials: 60, reversals: [] }), true);
  const run = runObserver(() => true);
  assert.equal(run.state.validTrials, 60);
  assert.equal(run.summary.stable, false);
  assert.equal(run.summary.score, null);
  assert.equal(run.summary.speedEstimate, null);
  assert.match(run.summary.qualityReason, /reversals|bounds/);
  assert.deepEqual(advanceStaircase(run.state, false), run.state);
});

test('deterministic threshold observer settles near its known speed independently of start', () => {
  for (const start of [0.2, 0.8, 2]) {
    const run = runObserver(speed => speed <= 1.2, start);
    assert.equal(run.summary.stable, true);
    assert.ok(Math.abs(run.summary.score / 1.2 - 1) < 0.09, `start ${start}: ${run.summary.score}`);
    const expected = Math.exp(run.state.reversals.slice(-6).reduce((total, reversal) => total + Math.log(reversal.speed), 0) / 6);
    assert.ok(Math.abs(run.summary.score - expected) < 1e-6);
    assert.equal(run.summary.validTrials, run.state.validTrials);
  }
});

test('simulated stochastic observers locate the known 50 percent point across seeds', () => {
  const estimates = [];
  for (let seed = 1; seed <= 60; seed++) {
    let randomState = seed;
    const random = () => { randomState = Math.imul(randomState, 1664525) + 1013904223 | 0; return (randomState >>> 0) / 4294967296; };
    const guess = 1 / 70;
    const odds = (1 - guess) / (0.5 - guess) - 1;
    const run = runObserver(speed => random() < guess + (1 - guess) / (1 + odds * (speed / 1.2) ** 12));
    if (run.summary.stable) estimates.push(run.summary.score);
  }
  assert.ok(estimates.length >= 54, `only ${estimates.length} of 60 valid estimates`);
  const mean = estimates.reduce((sum, score) => sum + score, 0) / estimates.length;
  assert.ok(Math.abs(mean / 1.2 - 1) < 0.12, `mean ${mean}`);
});

test('summary excludes invalid attempts and refuses boundary or inconsistent states', () => {
  const run = runObserver(speed => speed <= 1.2);
  const trials = [...run.trials, { speed: 4, correct: true, hits: 4, targetCount: 4, valid: false, reason: 'hidden' }];
  const summary = summarizeAssessment(trials, run.state);
  assert.equal(summary.score, run.summary.score);
  assert.equal(summary.totalHits, run.summary.totalHits);
  assert.equal(summary.invalidTrials, 1);
  assert.equal(summary.attemptedTrials, run.trials.length + 1);
  const touching = summarizeAssessment(trials, { ...run.state, boundaryHits: 4 });
  assert.equal(touching.stable, false);
  assert.equal(touching.score, null);
  assert.match(touching.qualityReason, /speed bounds/);
  const inconsistent = summarizeAssessment(trials, { ...run.state, validTrials: 1 });
  assert.equal(inconsistent.stable, false);
  assert.match(inconsistent.qualityReason, /inconsistent/);
  assert.equal(summarizeAssessment([]).score, null);
});

test('pending unanswered attempts remain separate from invalid attempts and export as pending', () => {
  const pending = { valid: null, invalidReason: null, speed: 0.8, targetCount: 4, targets: [0, 1, 2, 3] };
  const state = createStaircase();
  const initial = summarizeAssessment([pending], state);
  assert.equal(initial.pendingTrials, 1);
  assert.equal(initial.invalidTrials, 0);
  assert.equal(initial.validTrials, 0);
  assert.equal(initial.attemptedTrials, 1);
  assert.equal(initial.rawTrials, 1);
  const invalid = { ...pending, valid: false, invalidReason: 'hidden' };
  const summary = summarizeAssessment([pending, invalid, { status: 'invalid' }, { invalidReason: 'resize' }], state);
  assert.equal(summary.pendingTrials, 1);
  assert.equal(summary.invalidTrials, 3);
  assert.equal(summary.attemptedTrials, 4);
  const table = exportTrialTSV([record({ trials: [pending, invalid] })]).trimEnd().split('\n').map(line => line.split('\t'));
  const status = table[0].indexOf('trial_status');
  const validity = table[0].indexOf('valid');
  assert.equal(table[1][status], 'pending');
  assert.equal(table[1][validity], 'n/a');
  assert.equal(table[2][status], 'invalid');
  assert.equal(table[2][validity], 'false');
  const event = exportEventTSV([record({ trials: [pending] })]).trimEnd().split('\n').map(line => line.split('\t'));
  assert.equal(event[1][event[0].indexOf('trial_status')], 'pending');
  assert.equal(event[1][event[0].indexOf('valid')], 'n/a');
});

test('comparison keys isolate protocol, initial speed, display geometry, calibration, and legacy', () => {
  const base = record();
  assert.equal(comparisonKey(base), comparisonKey(record({ id: 'another', note: 'irrelevant', finishedAt: '2030-01-01' })));
  assert.equal(comparisonKey(base), comparisonKey(record({ geometrySignature: { distanceCm: 60, height: 600, width: 1000 } })));
  for (const patch of [
    { protocolVersion: 'new' }, { scoringVersion: 'new' }, { motionModelVersion: 'new' },
    { settings: { ...base.settings, speed: 1 } }, { calibrationId: 'another' },
    { geometrySignature: { width: 1200 } }, { renderMode: 'stereo' }
  ]) assert.notEqual(comparisonKey(base), comparisonKey(record(patch)));
  const old = { settings: base.settings, trials: [] };
  assert.match(comparisonKey(old), /^legacy:/);
  assert.notEqual(comparisonKey(base), comparisonKey(old));
  assert.notEqual(comparisonKey(record({ calibrationId: null, environment: { width: 390, height: 844 } })), comparisonKey(record({ calibrationId: null, environment: { width: 1440, height: 900 } })));
  assert.notEqual(comparisonKey(record({ calibrationId: null, environment: { screen: { pixelRatio: 1 } } })), comparisonKey(record({ calibrationId: null, environment: { screen: { pixelRatio: 2 } } })));
  assert.notEqual(comparisonKey(record({ environment: { input: 'keyboard-mouse' } })), comparisonKey(record({ environment: { input: 'touch' } })));
  assert.equal(comparisonKey(record({ environment: { input: 'touch' } })), comparisonKey(record({ inputMethod: 'touch' })));
});

test('trial export keeps invalid and legacy records, control characters, seeds, and staircase audit', () => {
  const sessions = [record({
    completed: true, note: '=HYPERLINK("bad")\tline\nnext',
    trials: [
      { speed: 0.8, correct: true, hits: 4, targetCount: 4, targets: [0, 2, 4, 6], selected: [0, 2, 4, 6], motionSeed: 123, responseSeconds: 1.25, staircaseBefore: createStaircase(), staircaseAfter: advanceStaircase(createStaircase(), true) },
      { valid: false, reason: '\t=FORMULA', motionSeed: 456, phases: [{ phase: 'track', onsetMs: 2000, durationMs: 1000 }] }
    ]
  }), { id: 'legacy', settings: { targets: 4, speed: 0.8 }, trials: [{ speed: 0.8, correct: false, hits: 2, targetCount: 4 }] }];
  const tsv = exportTrialTSV(sessions);
  const lines = tsv.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  const headers = lines[0].split('\t');
  for (const line of lines.slice(1)) assert.equal(line.split('\t').length, headers.length);
  const first = Object.fromEntries(headers.map((header, index) => [header, lines[1].split('\t')[index]]));
  assert.equal(first.motion_seed, '123');
  assert.equal(first.response_time, '1.25');
  assert.equal(first.target_ids, '[0,2,4,6]');
  assert.match(first.staircase_after, /currentSpeed/);
  assert.equal(first.note.startsWith("'="), true);
  assert.match(first.note, /\\tline\\nnext/);
  const invalid = Object.fromEntries(headers.map((header, index) => [header, lines[2].split('\t')[index]]));
  assert.equal(invalid.valid, 'false');
  assert.equal(invalid.valid_index, 'n/a');
  assert.equal(invalid.invalid_reason.startsWith("'\\t="), true);
  assert.match(lines[3], /legacy/);
  assert.equal(exportTrialTSV({ sessions }), tsv);
  const quoted = exportTrialTSV([{ id: 'quote', note: '"unclosed\nsecond line', trials: [{ correct: false }] }]);
  assert.equal(quoted.trimEnd().split('\n').length, 2);
  assert.match(quoted, /'"unclosed\\nsecond line/);
});

test('TSV note controls remain visible and never alter table boundaries', () => {
  const note = '\u0000=\u000bnote\u0085next\u2028text\u2029end';
  const sessions = [{ id: 'local-note', note, trials: [{ correct: false }] }];
  const [header, row] = exportTrialTSV(sessions).trimEnd().split('\n');
  const index = header.split('\t').indexOf('note');
  assert.equal(row.split('\t')[index], "'\\u0000=\\u000bnote\\u0085next\\u2028text\\u2029end");
  assert.equal(sessions[0].note, note);
});

test('event export uses seconds, leaves missing legacy timing unknown and supplies a dictionary', () => {
  const modern = record({ events: [{ type: 'blur', phase: 'track', trial: 1, onsetMs: 3500, durationMs: 0 }], trials: [{ valid: false, reason: 'blur', motionSeed: 4, stages: [{ phase: 'identify', onsetMs: 0, offsetMs: 2000 }, { phase: 'track', onsetMs: 2000, offsetMs: 3500 }] }] });
  const old = { id: 'legacy', trials: [{ speed: 1, correct: true, hits: 4, targetCount: 4 }] };
  const lines = exportEventTSV([modern, old]).trimEnd().split('\n');
  assert.match(lines[0], /^onset\tduration\ttrial_type\t/);
  assert.equal(lines.length, 5);
  assert.match(lines[1], /^3.5\t0\tblur\t/);
  assert.match(lines[2], /^0\t2\tidentify\t/);
  assert.match(lines[3], /^2\t1.5\ttrack\t/);
  assert.match(lines[4], /^n\/a\tn\/a\ttrial\tlegacy\t/);
  const dictionary = JSON.parse(exportDataDictionary());
  assert.equal(dictionary.BIDSCompliance, false);
  assert.equal(dictionary.fields.onset.Units, 's');
  assert.equal(dictionary.fields.response_time.Units, 's');
  assert.match(dictionary.CandidateAssessment, /Reliability/);
});

test('SessionRunner-shaped exports retain frame quality, phase boundaries and all input events', () => {
  const selection = { type: 'selection', id: 0, selected: true, input: 'keyboard', onsetMs: 10200 };
  const runnerTrial = {
    id: 'attempt-id', attempt: 2, trial: 1, seed: 123, motionSeed: 123, targetSeed: 456,
    targets: [0, 1, 2, 3], selected: [0, 1, 4, 5], targetCount: 4, speed: 0.8,
    correct: false, hits: 2, valid: true, status: 'answered', simulationMs: 8000,
    responseSeconds: 1.5,
    phases: [{ phase: 'identify', onsetMs: 0, offsetMs: 2000, durationMs: 2000 }, { phase: 'track', onsetMs: 2000, offsetMs: 10000, durationMs: 8000 }, { phase: 'recall', onsetMs: 10000, offsetMs: 11500, durationMs: 1500 }],
    frameIntervals: { identify: [16, 17, 16], track: Array(500).fill(16), recall: [16, 16] },
    frameQuality: { intervalCount: 500, frameCount: 501, totalMs: 8000, meanIntervalMs: 16, medianIntervalMs: 16, p95IntervalMs: 16, maxGapMs: 16, observedFps: 62.5 },
    events: [selection, { ...selection, id: 1 }, { type: 'confirm', input: 'button', onsetMs: 11500 }],
    staircaseBefore: createStaircase(), staircaseAfter: advanceStaircase(createStaircase(), false)
  };
  const session = record({ events: [{ ...selection, trial: 2, phase: 'recall' }], trials: [runnerTrial] });
  const decodeCell = cell => cell.replace(/\\([\\tnr])/g, (_, char) => ({ '\\': '\\', t: '\t', n: '\n', r: '\r' })[char]);
  const rows = content => {
    const [header, ...lines] = content.trimEnd().split('\n').map(line => line.split('\t'));
    return lines.map(line => Object.fromEntries(header.map((key, index) => [key, decodeCell(line[index])])));
  };
  const trial = rows(exportTrialTSV([session]))[0];
  const stats = JSON.parse(trial.frame_stats);
  assert.equal(stats.observedFps, 62.5);
  assert.equal(stats.maxGapMs, 16);
  assert.equal(stats.simulationMs, 8000);
  assert.equal(stats.phaseSummaries.track.intervalCount, 500);
  assert.equal(stats.phaseSummaries.track.totalMs, 8000);
  assert.ok(trial.frame_stats.length < 1200, 'compact statistics must not duplicate raw interval arrays');
  assert.equal(session.trials[0].frameIntervals.track.length, 500);
  const events = rows(exportEventTSV([session]));
  assert.equal(events.filter(event => event.event_type === 'phase').length, 3);
  assert.equal(events.filter(event => event.event_type === 'selection').length, 2, 'same-time different ball selections must survive');
  assert.equal(events.filter(event => event.event_type === 'confirm').length, 1);
  assert.deepEqual(events.filter(event => event.event_type === 'selection').map(event => JSON.parse(event.details).id).sort(), [0, 1]);
  assert.ok(events.some(event => event.event_source === 'trial.phases'));
  assert.ok(events.some(event => event.event_source === 'trial.events'));
  assert.equal(events.find(event => event.event_type === 'confirm').trial_index, '2');
  const dictionary = JSON.parse(exportDataDictionary());
  assert.match(dictionary.fields.event_source.Description, /input events/);
  assert.match(dictionary.fields.frame_stats.Description, /Raw interval arrays remain/);
});
