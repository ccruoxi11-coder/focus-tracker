import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionRunner } from '../dist/session.js';
import { createWorld, advanceWorld } from '../dist/physics.js';

function harness(mode = 'practice', settings = { targets: 4, trials: 5, speed: 0.8, trackingSeconds: 5 }) {
  let now = 0, seed = 10, world, phase, lastTime = null;
  const completed = [], checkpoints = [], pauses = [];
  const runner = new SessionRunner({ mode, settings, environment: { geometrySignature: 'fixed-test-display' },
    now: () => now, wallNow: () => Date.UTC(2026, 10, 26) + now, randomSeed: () => ++seed,
    onStage: stage => {
      if (stage.newTrial) world = createWorld({ seed: stage.trial.seed, speed: stage.trial.speed });
      if (stage.phase !== phase || stage.newTrial) lastTime = null;
      phase = stage.phase;
    },
    onFinish: record => completed.push(record), onCheckpoint: record => checkpoints.push(record), onPause: value => pauses.push(value)
  });
  runner.start();
  function frame(step = 1000 / 60) {
    now += step;
    const delta = lastTime === null ? 0 : now - lastTime;
    lastTime = now;
    if (phase === 'track' && delta <= 250) advanceWorld(world, delta / 1000);
    runner.frame({ time: now, deltaMs: delta, phase, simulationMs: world.elapsed * 1000 });
  }
  function until(condition, step = 1000 / 60) {
    for (let frames = 0; !condition(); frames++) {
      if (frames > 20000) throw new Error('session did not reach expected state');
      frame(step);
    }
  }
  function recall(step = 1000 / 60) {
    until(() => runner.phase === 'recall' && runner.phaseStartedAt !== null, step);
  }
  function answer(correct = true) {
    const selected = runner.current.targets.slice();
    if (!correct) selected[0] = Array.from({ length: 8 }, (_, id) => id).find(id => !selected.includes(id));
    for (const id of selected) assert.equal(runner.select(id, 'test'), true);
    assert.equal(runner.submit('test'), true);
  }
  return { runner, completed, checkpoints, pauses, frame, until, recall, answer, advance: value => { now += value; }, get world() { return world; } };
}

test('stages follow presented frames and produce equivalent scores at 30, 60 and 120 Hz', () => {
  const results = [];
  for (const fps of [30, 60, 120]) {
    const h = harness();
    for (let trial = 0; trial < 5; trial++) {
      h.recall(1000 / fps);
      assert.ok(Math.abs(h.runner.current.simulationMs - 5000) <= 1000 / fps + 10);
      h.answer(trial % 2 === 0);
      h.until(() => h.runner.phase !== 'feedback', 1000 / fps);
    }
    assert.equal(h.completed.length, 1);
    const record = h.completed[0];
    assert.equal(record.completed, true);
    assert.equal(record.summary.totalTrials, 5);
    assert.equal(record.summary.invalidTrials, 0);
    assert.equal(record.summary.accuracy, 60);
    assert.equal(record.trials.every(trial => trial.phases.length === 4), true);
    assert.equal(record.trials.every(trial => trial.seed !== undefined && trial.targetSeed !== undefined), true);
    assert.ok(record.events.some(event => event.type === 'session_complete'));
    results.push(record.summary.score);
  }
  assert.equal(new Set(results).size, 1);
});

test('a long frame invalidates a trial without adjusting speed and resume uses a fresh seed', () => {
  const h = harness('assessment');
  h.until(() => h.runner.phase === 'track' && h.runner.phaseStartedAt !== null);
  const original = h.runner.current;
  const speed = h.runner.speed;
  h.frame(300);
  assert.equal(h.runner.paused, true);
  assert.equal(original.valid, false);
  assert.equal(original.invalidReason, 'frame_gap');
  assert.equal(h.runner.staircase.validTrials, 0);
  h.advance(10000);
  h.runner.resume();
  assert.equal(h.runner.phase, 'identify');
  assert.equal(h.runner.speed, speed);
  assert.notEqual(h.runner.current.seed, original.seed);
  assert.notEqual(h.runner.current.targetSeed, original.targetSeed);
  assert.equal(h.runner.record.quality.invalidTrials, 1);
});

test('identify and recall interruptions exclude the old response and do not grant more exposure', () => {
  for (const at of ['identify', 'recall']) {
    const h = harness();
    if (at === 'recall') h.recall(); else h.frame();
    const old = h.runner.current;
    h.runner.pause('hidden');
    assert.equal(h.runner.submit(), false);
    h.advance(5000);
    h.runner.resume();
    assert.equal(h.runner.phase, 'identify');
    assert.equal(old.valid, false);
    assert.equal(h.runner.validTrials.length, 0);
    assert.equal(h.runner.speed, 0.8);
    assert.notEqual(h.runner.current.seed, old.seed);
  }
});

test('feedback pause preserves one scored response and cannot advance the staircase twice', () => {
  const h = harness('assessment');
  h.recall(); h.answer();
  const state = JSON.stringify(h.runner.staircase);
  h.frame(); h.runner.pause();
  h.advance(5000); h.runner.resume();
  h.until(() => h.runner.phase === 'identify');
  assert.equal(h.runner.validTrials.length, 1);
  assert.equal(JSON.stringify(h.runner.staircase), state);
  assert.equal(h.runner.record.quality.invalidTrials, 0);
});

test('low frame rate is reported rather than silently accepting less useful visual motion', () => {
  const h = harness();
  h.until(() => h.runner.paused, 50);
  assert.equal(h.runner.current.invalidReason, 'low_fps');
  assert.equal(h.runner.current.valid, false);
  assert.equal(h.runner.speed, 0.8);
});

test('standard practice finishes exactly 20 valid rounds through all three adaptation ranges', () => {
  const h = harness('practice', { targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 });
  for (let trial = 0; trial < 20; trial++) {
    h.recall(); h.answer(trial % 2 === 0);
    h.until(() => h.runner.phase !== 'feedback');
  }
  assert.equal(h.completed.length, 1);
  assert.equal(h.completed[0].summary.totalTrials, 20);
  assert.equal(h.completed[0].trials.length, 20);
  assert.equal(h.completed[0].settings.trials, 20);
  assert.equal(h.completed[0].completed, true);
  assert.equal(h.completed[0].summary.invalidTrials, 0);
  assert.equal(h.completed[0].trials[0].staircaseAfter.currentSpeed, h.completed[0].trials[1].speed);
  assert.equal(h.completed[0].staircase.currentSpeed, h.runner.speed);
});

test('a complete candidate assessment stops after 30 valid rounds with enough reversals', () => {
  const h = harness('assessment');
  for (let trial = 0; trial < 30; trial++) {
    h.recall(); h.answer(trial % 2 === 0);
    h.until(() => h.runner.phase !== 'feedback');
  }
  assert.equal(h.completed.length, 1);
  const record = h.completed[0];
  assert.equal(record.summary.totalTrials, 30);
  assert.equal(record.summary.stable, true);
  assert.ok(record.summary.score > 0);
  assert.equal(record.summary.reversalCount, 29);
});

test('changed display conditions and partial assessments never receive a threshold', () => {
  const h = harness('assessment');
  h.recall(); h.answer();
  h.until(() => h.runner.phase === 'identify');
  h.runner.markConditionsChanged();
  h.runner.finish(false);
  h.runner.finish(false);
  assert.equal(h.completed.length, 1);
  assert.equal(h.completed[0].quality.comparable, false);
  assert.equal(h.completed[0].summary.score, null);
  assert.equal(h.completed[0].summary.speedEstimate, null);
  assert.equal(h.completed[0].summary.stable, false);
  assert.equal(h.completed[0].status, 'partial');
});

test('checkpoints preserve pending state and cannot mutate the live runner', () => {
  const h = harness();
  const first = h.checkpoints.at(-1);
  assert.equal(first.trials[0].valid, null);
  assert.equal(first.summary.invalidTrials, 0);
  assert.equal(first.summary.pendingTrials, 1);
  first.trials[0].targets.length = 0;
  assert.equal(h.runner.current.targets.length, 4);
  h.runner.finish(false);
  assert.equal(h.completed[0].trials[0].valid, false);
  assert.equal(h.completed[0].summary.invalidTrials, 1);
  assert.equal(h.completed[0].summary.pendingTrials, 0);
});
