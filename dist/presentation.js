// These defaults are provisional product quality rules, not clinical standards.
export const FRAME_QUALITY_DEFAULTS = Object.freeze({
  maxFrameGapMs: 250,
  minTrackingFps: 24,
  maxOverrunMs: 100
});

export function summarizeFrames(intervals) {
  if (!Array.isArray(intervals) || intervals.some(value => !Number.isFinite(value) || value < 0)) {
    throw new TypeError('Frame intervals must be an array of nonnegative millisecond values.');
  }
  const samples = intervals.filter(value => value > 0);
  const ordered = samples.slice().sort((left, right) => left - right);
  const intervalCount = samples.length;
  const totalMs = samples.reduce((total, value) => total + value, 0);
  const middle = Math.floor(intervalCount / 2);
  return {
    intervalCount,
    frameCount: intervals.length ? intervalCount + 1 : 0,
    totalMs,
    meanIntervalMs: intervalCount ? totalMs / intervalCount : 0,
    medianIntervalMs: intervalCount ? intervalCount % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2 : 0,
    p95IntervalMs: intervalCount ? ordered[Math.ceil(intervalCount * 0.95) - 1] : 0,
    maxGapMs: intervalCount ? ordered.at(-1) : 0,
    observedFps: totalMs ? intervalCount * 1000 / totalMs : 0
  };
}

export function qualityReason(summary, policy = {}) {
  const limits = { ...FRAME_QUALITY_DEFAULTS, ...policy };
  for (const key of ['maxFrameGapMs', 'minTrackingFps', 'maxOverrunMs']) {
    if (!Number.isFinite(limits[key]) || limits[key] < 0) throw new TypeError('Invalid presentation quality settings.');
  }
  const overrunMs = limits.overrunMs ?? 0;
  if (!summary || !Number.isFinite(summary.maxGapMs) || !Number.isFinite(summary.observedFps)
      || !Number.isInteger(summary.intervalCount) || summary.intervalCount < 0
      || !Number.isFinite(overrunMs) || overrunMs < 0) {
    throw new TypeError('Invalid presentation quality data.');
  }
  if (summary.maxGapMs > limits.maxFrameGapMs) return 'frame_gap';
  if (overrunMs > limits.maxOverrunMs) return 'phase_overrun';
  if (summary.intervalCount && summary.observedFps < limits.minTrackingFps) return 'low_fps';
  return null;
}

// Place recall labels without changing the sphere positions or camera geometry.
// The fallback grid lets coincident projected points remain individually answerable.
export function layoutLabels(points, { width, height, labelSize = 32, gap = 6, padding = 6 } = {}) {
  if (!Array.isArray(points) || points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))
      || ![width, height, labelSize, gap, padding].every(Number.isFinite)
      || width <= 0 || height <= 0 || labelSize <= 0 || gap < 0 || padding < 0) {
    throw new TypeError('Invalid sphere-label positions.');
  }
  if (!points.length) return [];
  const size = Math.min(labelSize, Math.max(1, width - padding * 2), Math.max(1, height - padding * 2));
  const half = size / 2;
  const left = Math.min(width / 2, half + padding);
  const right = Math.max(left, width - half - padding);
  const top = Math.min(height / 2, half + padding);
  const bottom = Math.max(top, height - half - padding);
  const stride = size + gap;
  const placed = [];
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  for (const point of points) {
    const candidates = [{ x: point.x, y: point.y }];
    for (let ring = 1; ring <= 4; ring++) {
      for (let direction = 0; direction < 16; direction++) {
        const angle = direction * Math.PI / 8;
        candidates.push({ x: point.x + Math.cos(angle) * stride * ring, y: point.y + Math.sin(angle) * stride * ring });
      }
    }
    for (let y = top; y <= bottom + 0.01; y += stride) {
      for (let x = left; x <= right + 0.01; x += stride) candidates.push({ x, y });
    }
    let best = null;
    let lowest = Infinity;
    for (const candidate of candidates) {
      const x = clamp(candidate.x, left, right);
      const y = clamp(candidate.y, top, bottom);
      let overlap = 0;
      for (const other of placed) {
        const overlapX = Math.max(0, stride - Math.abs(x - other.x));
        const overlapY = Math.max(0, stride - Math.abs(y - other.y));
        overlap += overlapX * overlapY;
      }
      const distance = (x - point.x) ** 2 + (y - point.y) ** 2;
      const score = overlap * 1e7 + distance;
      if (score < lowest) { lowest = score; best = { ...point, x, y, anchorX: point.x, anchorY: point.y, size }; }
    }
    placed.push(best);
  }
  return placed;
}
