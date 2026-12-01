import { makeId, adjustSpeed, summarizeSession } from './model.js?v=10';
import { APP_VERSION, makeProtocol, createStaircase, advanceStaircase, shouldFinishAssessment, summarizeAssessment, comparisonKey } from './protocol.js?v=10';
import { createRandom } from './physics.js?v=10';
import { summarizeFrames, qualityReason } from './presentation.js?v=10';

const clone = value => JSON.parse(JSON.stringify(value));
const round = value => Math.round(value * 1000) / 1000;
const defaultSeed = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0];

export const REASONS = {
  manual_pause: 'Manual pause', hidden: 'Page moved to the background', focus_lost: 'Window lost focus',
  frame_gap: 'Long frame interval', low_fps: 'Frame rate too low',
  phase_overrun: 'Phase timing exceeded the quality limit', simulation_mismatch: 'Motion and display timing differed',
  geometry_changed: 'Window or full-screen dimensions changed', display_changed: 'Display or zoom changed',
  webgl_lost: 'The 3D display was interrupted', session_ended: 'Session ended early'
};

/** A presentation-driven session. It owns no wall-clock stage timers or rendering. */
export class SessionRunner {
  constructor({ mode = 'practice', settings, environment = {}, calibration = null,
    now = () => performance.now(), wallNow = () => Date.now(), randomSeed = defaultSeed,
    onStage = () => {}, onChange = () => {}, onPause = () => {},
    onFinish = () => {}, onCheckpoint = () => {} } = {}) {
    this.protocol = makeProtocol(mode, settings);
    this.now = now;
    this.wallNow = wallNow;
    this.randomSeed = randomSeed;
    this.onStage = onStage;
    this.onChange = onChange;
    this.onPause = onPause;
    this.onFinish = onFinish;
    this.onCheckpoint = onCheckpoint;
    this.phase = 'idle';
    this.paused = false;
    this.finished = false;
    this.current = null;
    this.phaseStartedAt = null;
    this.staircase = createStaircase(this.protocol.settings.speed);
    this.speed = this.protocol.settings.speed;
    this.startedAt = null;
    this.pausedMs = 0;
    this.pauseStartedAt = null;
    this.lastUiAt = -Infinity;
    this.record = {
      id: makeId(), appVersion: APP_VERSION, mode, protocol: clone(this.protocol),
      protocolId: this.protocol.id, protocolVersion: this.protocol.version,
      scoringVersion: this.protocol.scoringVersion, motionModelVersion: this.protocol.motionModelVersion,
      renderMode: 'perspective-3d', settings: clone(this.protocol.settings),
      environment: clone(environment), calibration: clone(calibration),
      calibrationId: calibration?.id || null, geometrySignature: environment.geometrySignature || '',
      trials: [], events: [], quality: { comparable: true, reasons: [], invalidTrials: 0 },
      status: 'running', completed: false, note: '', summary: null
    };
    this.record.comparisonKey = comparisonKey(this.record);
  }

  get validTrials() { return this.record.trials.filter(trial => trial.valid === true && typeof trial.correct === 'boolean'); }

  adaptationState() {
    return this.record.mode === 'assessment' ? clone(this.staircase) : {
      algorithm: 'practice-multipliers-v1', currentSpeed: this.speed, validTrials: this.validTrials.length
    };
  }

  get snapshot() {
    return { phase: this.phase, paused: this.paused, finished: this.finished,
      mode: this.record.mode, validCount: this.validTrials.length,
      invalidCount: this.record.quality.invalidTrials, current: this.current,
      protocol: this.protocol, speed: this.speed, staircase: this.staircase,
      phaseStartedAt: this.phaseStartedAt };
  }

  event(type, extra = {}, time = this.now()) {
    const event = { type, phase: this.phase, trial: this.current?.attempt || null,
      onsetMs: round(Math.max(0, time - this.startedAt)), ...extra };
    this.record.events.push(event);
    return event;
  }

  start() {
    if (this.startedAt !== null) return;
    this.startedAt = this.now();
    this.record.startedAt = new Date(this.wallNow()).toISOString();
    this.event('session_start');
    this.newTrial();
  }

  newTrial() {
    if (this.finished) return;
    const seed = this.randomSeed() >>> 0;
    const targetSeed = this.randomSeed() >>> 0;
    const random = createRandom(targetSeed);
    const choices = Array.from({ length: 8 }, (_, id) => id);
    for (let index = 7; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [choices[index], choices[other]] = [choices[other], choices[index]];
    }
    this.current = {
      id: makeId(), attempt: this.record.trials.length + 1, trial: this.validTrials.length + 1,
      seed, motionSeed: seed, targetSeed, targets: choices.slice(0, this.protocol.settings.targets),
      selected: [], targetCount: this.protocol.settings.targets, speed: this.speed,
      correct: null, hits: null, valid: null, status: 'running',
      phases: [], events: [], frameIntervals: {}, staircaseBefore: this.adaptationState(),
      geometrySignature: this.record.geometrySignature
    };
    this.record.trials.push(this.current);
    this.paused = false;
    this.setPhase('identify', true);
    this.checkpoint();
  }

  setPhase(phase, newTrial = false) {
    this.phase = phase;
    this.phaseStartedAt = null;
    this.onStage({ phase, newTrial, trial: this.current, speed: this.current?.speed || this.speed });
    this.onChange(this.snapshot);
  }

  closePhase(time = this.now()) {
    if (!this.current || this.phaseStartedAt === null) return;
    const phase = this.current.phases.at(-1);
    if (phase && phase.offsetMs === null) {
      phase.offsetMs = round(time - this.startedAt);
      phase.durationMs = round(Math.max(0, time - this.phaseStartedAt));
    }
    this.phaseStartedAt = null;
  }

  frame({ time, deltaMs, phase, simulationMs = 0 }) {
    if (this.finished || this.paused || !this.current || phase !== this.phase) return;
    if (!Number.isFinite(time) || !Number.isFinite(deltaMs) || deltaMs < 0) return;
    if (this.phaseStartedAt === null) {
      this.phaseStartedAt = time;
      this.current.phases.push({ phase, onsetMs: round(time - this.startedAt), offsetMs: null, durationMs: null });
      this.current.frameIntervals[phase] = [];
      this.event('phase_start', {}, time);
      this.checkpoint();
      this.onChange(this.snapshot);
    } else if (deltaMs > 0) {
      this.current.frameIntervals[phase].push(round(deltaMs));
    }
    if (phase === 'track') this.current.simulationMs = round(simulationMs);
    if (phase !== 'feedback' && deltaMs > this.protocol.quality.maxFrameGapMs) {
      this.pause('frame_gap', time);
      return;
    }
    const elapsed = time - this.phaseStartedAt;
    if (time - this.lastUiAt > 200) {
      this.lastUiAt = time;
      this.onChange({ ...this.snapshot, elapsedMs: elapsed });
    }
    const duration = phase === 'identify' ? this.protocol.identifyMs : phase === 'track' ? this.protocol.trackingMs : phase === 'feedback' ? this.protocol.feedbackMs : Infinity;
    if (elapsed + 0.01 < duration) return;
    if (phase === 'track') {
      const frames = summarizeFrames(this.current.frameIntervals.track);
      const problem = qualityReason(frames, { ...this.protocol.quality, overrunMs: Math.max(0, elapsed - duration) });
      this.current.frameQuality = frames;
      this.current.simulationMs = round(simulationMs);
      if (problem || Math.abs(simulationMs - elapsed) > 30) {
        this.pause(problem || 'simulation_mismatch', time);
        return;
      }
    } else if (phase === 'identify' && elapsed - duration > this.protocol.quality.maxOverrunMs) {
      this.pause('phase_overrun', time);
      return;
    }
    this.closePhase(time);
    if (phase === 'identify') this.setPhase('track');
    else if (phase === 'track') this.setPhase('recall');
    else if (phase === 'feedback') {
      this.checkpoint();
      if (this.record.mode === 'assessment' ? shouldFinishAssessment(this.staircase) : this.validTrials.length >= this.protocol.settings.trials) this.finish(true);
      else this.newTrial();
    }
  }

  select(id, input = 'button') {
    if (this.phase !== 'recall' || this.paused || this.phaseStartedAt === null || !Number.isInteger(id) || id < 0 || id > 7) return false;
    const selected = this.current.selected;
    const index = selected.indexOf(id);
    if (index >= 0) selected.splice(index, 1);
    else if (selected.length < this.current.targetCount) selected.push(id);
    else return false;
    this.current.events.push({ type: 'selection', id, selected: selected.includes(id), input, onsetMs: round(this.now() - this.startedAt) });
    this.onChange(this.snapshot);
    return true;
  }

  submit(input = 'button') {
    if (this.phase !== 'recall' || this.paused || this.phaseStartedAt === null || this.current.selected.length !== this.current.targetCount) return false;
    const now = this.now();
    this.current.hits = this.current.selected.filter(id => this.current.targets.includes(id)).length;
    this.current.correct = this.current.hits === this.current.targetCount;
    this.current.responseSeconds = round((now - this.phaseStartedAt) / 1000);
    this.current.valid = true;
    this.current.status = 'answered';
    this.current.events.push({ type: 'confirm', input, onsetMs: round(now - this.startedAt) });
    this.closePhase(now);
    if (this.record.mode === 'assessment') {
      this.staircase = advanceStaircase(this.staircase, this.current.correct);
      this.speed = this.staircase.currentSpeed;
    } else {
      this.speed = adjustSpeed(this.speed, this.current.correct, this.validTrials.length - 1);
    }
    this.current.staircaseAfter = this.adaptationState();
    this.event('trial_answer', { correct: this.current.correct, hits: this.current.hits }, now);
    this.setPhase('feedback');
    this.checkpoint();
    return true;
  }

  pause(reason = 'manual_pause', time = this.now()) {
    if (this.finished || this.paused || !this.current) return;
    this.closePhase(time);
    if (this.current.valid !== true) {
      this.current.valid = false;
      this.current.status = 'invalid';
      this.current.invalidReason = reason;
      this.current.frameQuality = summarizeFrames(this.current.frameIntervals.track || []);
      this.record.quality.invalidTrials += 1;
      this.event('trial_invalid', { reason }, time);
    }
    this.pauseStartedAt = time;
    this.paused = true;
    this.record.status = 'paused';
    this.event('pause', { reason }, time);
    this.onPause({ reason, restartTrial: this.current.valid !== true });
    this.onChange(this.snapshot);
    this.checkpoint();
  }

  resume() {
    if (this.finished || !this.paused) return;
    const now = this.now();
    this.pausedMs += Math.max(0, now - this.pauseStartedAt);
    this.pauseStartedAt = null;
    this.paused = false;
    this.record.status = 'running';
    this.event('resume');
    if (this.current.valid === true) this.setPhase('feedback');
    else this.newTrial();
    this.checkpoint();
  }

  markConditionsChanged(reason = 'geometry_changed') {
    const fresh = !this.record.quality.reasons.includes(reason);
    if (fresh) this.record.quality.reasons.push(reason);
    this.record.quality.comparable = false;
    if (this.paused) {
      if (fresh) { this.event('conditions_changed', { reason }); this.checkpoint(); }
    } else this.pause(reason);
  }

  checkpoint() {
    this.updateRecord();
    this.onCheckpoint(clone(this.record));
  }

  updateRecord() {
    const pause = this.paused && this.pauseStartedAt !== null ? Math.max(0, this.now() - this.pauseStartedAt) : 0;
    this.record.durationSeconds = Math.max(0, round((this.now() - this.startedAt - this.pausedMs - pause) / 1000));
    this.record.updatedAt = new Date(this.wallNow()).toISOString();
    const basic = summarizeSession(this.record.trials);
    this.record.summary = this.record.mode === 'assessment' ? { ...basic, ...summarizeAssessment(this.record.trials, this.staircase) } : basic;
    this.record.staircase = this.adaptationState();
  }

  finish(completed = false) {
    if (this.finished) return;
    const now = this.now();
    this.closePhase(now);
    if (this.current && this.current.valid === null) {
      this.current.valid = false;
      this.current.status = 'invalid';
      this.current.invalidReason = 'session_ended';
      this.record.quality.invalidTrials += 1;
    }
    this.record.finishedAt = new Date(this.wallNow()).toISOString();
    this.record.completed = completed;
    this.record.status = completed ? 'complete' : 'partial';
    this.event(completed ? 'session_complete' : 'session_end');
    this.updateRecord();
    // Partial runs and changed display conditions never acquire a comparable threshold.
    if (this.record.mode === 'assessment' && (!completed || !this.record.quality.comparable)) {
      this.record.summary.score = null;
      this.record.summary.speedEstimate = null;
      this.record.summary.stable = false;
      this.record.summary.qualityReason = !completed ? 'The controlled session was incomplete. No threshold is available.' : 'Display conditions changed. No threshold is available.';
    }
    this.finished = true;
    this.phase = 'idle';
    this.onFinish(clone(this.record));
  }
}
