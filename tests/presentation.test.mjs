import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFrames, qualityReason, layoutLabels } from '../dist/presentation.js';

test('frame statistics retain the real gap while ignoring the phase first-frame zero', () => {
  const intervals = [0, 10, 20, 30, 40, 300];
  const original = intervals.slice();
  assert.deepEqual(summarizeFrames(intervals), {
    intervalCount: 5, frameCount: 6, totalMs: 400, meanIntervalMs: 80,
    medianIntervalMs: 30, p95IntervalMs: 300, maxGapMs: 300, observedFps: 12.5
  });
  assert.deepEqual(intervals, original);
  assert.equal(summarizeFrames([16, 20]).medianIntervalMs, 18);
  assert.equal(summarizeFrames([]).frameCount, 0);
  assert.equal(summarizeFrames([0]).frameCount, 1);
  assert.throws(() => summarizeFrames([NaN]));
  assert.throws(() => summarizeFrames([-1]));
});

test('quality flags gap, overrun and low fps according to explicit engineering policy', () => {
  assert.equal(qualityReason(summarizeFrames(Array(120).fill(1000 / 60))), null);
  assert.equal(qualityReason(summarizeFrames([0, 16, 251])), 'frame_gap');
  assert.equal(qualityReason(summarizeFrames([0, 16, 250]), { minTrackingFps: 0 }), null);
  assert.equal(qualityReason(summarizeFrames([0, 16, 16]), { overrunMs: 101 }), 'phase_overrun');
  assert.equal(qualityReason(summarizeFrames([0, 16, 16]), { overrunMs: 100 }), null);
  assert.equal(qualityReason(summarizeFrames([0, 50, 50])), 'low_fps');
  assert.equal(qualityReason(summarizeFrames([0, 1000 / 24, 1000 / 24])), null);
  assert.equal(qualityReason(summarizeFrames([])), null);
  assert.equal(qualityReason(summarizeFrames([0, 50, 50]), { minTrackingFps: 15 }), null);
  assert.throws(() => qualityReason(summarizeFrames([16]), { maxFrameGapMs: NaN }));
});

function assertReadable(labels, width, height) {
  assert.equal(labels.length, 8);
  for (const label of labels) {
    assert.ok(label.x - label.size / 2 >= 0);
    assert.ok(label.x + label.size / 2 <= width);
    assert.ok(label.y - label.size / 2 >= 0);
    assert.ok(label.y + label.size / 2 <= height);
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    assert.ok(Math.abs(labels[i].x - labels[j].x) >= 32 || Math.abs(labels[i].y - labels[j].y) >= 32, `labels ${i}/${j} overlap`);
  }
}

test('coincident recall labels remain selectable and do not move their sphere anchors', () => {
  const points = Array.from({ length: 8 }, (_, id) => ({ id, x: 175, y: 140 }));
  const original = structuredClone(points);
  const labels = layoutLabels(points, { width: 350, height: 280 });
  assertReadable(labels, 350, 280);
  assert.deepEqual(points, original);
  assert.ok(labels.every(label => label.anchorX === 175 && label.anchorY === 140));
  assert.deepEqual(layoutLabels(points, { width: 350, height: 280 }), labels);
});

test('labels near viewport edges are clamped while maintaining separate answer targets', () => {
  const points = Array.from({ length: 8 }, (_, id) => ({ id, x: id % 2 ? 389 : 1, y: id < 4 ? 1 : 199 }));
  const labels = layoutLabels(points, { width: 390, height: 200 });
  assertReadable(labels, 390, 200);
  assert.equal(labels[0].anchorX, 1);
  assert.equal(labels[1].anchorX, 389);
  assert.deepEqual(layoutLabels([], { width: 390, height: 200 }), []);
  assert.throws(() => layoutLabels(points, { width: 0, height: 200 }));
});
