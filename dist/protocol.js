// Candidate measurement rules for this application, not a clinical norm or an
// implementation of NeuroTracker's proprietary score. No browser or storage API.
import { summarizeFrames } from './presentation.js?v=10';

export const APP_VERSION = '2.0.0';

const LIMITS = Object.freeze({ minSpeed: 0.1, maxSpeed: 4, minTrials: 30, maxTrials: 60, minReversals: 8, maxBoundaryHits: 3 });
const DEFAULTS = Object.freeze({ targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 });
const QUALITY = Object.freeze({ maxFrameGapMs: 250, minTrackingFps: 24, maxOverrunMs: 100 });

function number(value, label) {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) throw new TypeError(label + ' must be a valid number.');
  return parsed;
}

function speedValue(value) {
  const speed = number(value, 'Speed');
  if (speed < LIMITS.minSpeed || speed > LIMITS.maxSpeed) throw new RangeError('Speed must be between 0.1 and 4.');
  return speed;
}

function precision(value) { return Math.round(value * 1e6) / 1e6; }

export function makeProtocol(mode = 'practice', input = {}) {
  if (!['practice', 'assessment'].includes(mode)) throw new RangeError('Invalid training mode.');
  let settings;
  if (mode === 'assessment') {
    settings = { targets: 4, trials: LIMITS.maxTrials, speed: 0.8, trackingSeconds: 8 };
  } else {
    const raw = { ...DEFAULTS, ...input };
    settings = {
      targets: number(raw.targets, 'Target count'),
      trials: number(raw.trials, 'Rounds'),
      speed: speedValue(raw.speed),
      trackingSeconds: number(raw.trackingSeconds, 'Tracking time')
    };
    if (![2, 3, 4].includes(settings.targets) || ![5, 20].includes(settings.trials) || ![5, 8, 12].includes(settings.trackingSeconds)) {
      throw new RangeError('Choose 2–4 targets, 5 or 20 rounds, and 5, 8 or 12 seconds of tracking.');
    }
  }
  return {
    id: mode === 'assessment' ? 'mot-assessment' : 'mot-practice',
    version: mode === 'assessment' ? '2.0.0-candidate-1' : '2.0.0',
    mode,
    candidate: mode === 'assessment',
    ballCount: 8,
    settings,
    identifyMs: mode === 'assessment' ? 2000 : 2500,
    trackingMs: settings.trackingSeconds * 1000,
    feedbackMs: 1500,
    scoringVersion: mode === 'assessment' ? 'reversal-geomean-candidate-1' : 'practice-geomean-v1',
    motionModelVersion: 'elastic-3d-v1',
    quality: { ...QUALITY },
    stopping: mode === 'assessment' ? {
      minValidTrials: LIMITS.minTrials,
      maxValidTrials: LIMITS.maxTrials,
      minReversals: LIMITS.minReversals,
      maxBoundaryHits: LIMITS.maxBoundaryHits,
      estimateReversals: 6
    } : { maxValidTrials: settings.trials }
  };
}

export function createStaircase(start = 0.8) {
  return {
    startSpeed: speedValue(start),
    currentSpeed: speedValue(start),
    validTrials: 0,
    reversals: [],
    boundaryHits: 0,
    lastDirection: null,
    lastStepLog10: 0.1
  };
}

function staircaseCopy(state) {
  if (!state || !Array.isArray(state.reversals) || !Number.isInteger(state.validTrials) || state.validTrials < 0
    || !Number.isInteger(state.boundaryHits) || state.boundaryHits < 0 || ![null, 'up', 'down'].includes(state.lastDirection)) {
    throw new TypeError('Invalid staircase state.');
  }
  speedValue(state.currentSpeed);
  return { ...state, reversals: state.reversals.map(reversal => ({ ...reversal })) };
}

export function advanceStaircase(state, correct, { valid = true } = {}) {
  const next = staircaseCopy(state);
  // Invalid or unanswered trials must not supply a response to the staircase.
  if (!valid || correct === null || correct === undefined) return next;
  if (typeof correct !== 'boolean') throw new TypeError('The response outcome must be a boolean.');
  if (state.validTrials >= LIMITS.maxTrials) return next;
  const direction = correct ? 'up' : 'down';
  const trial = state.validTrials + 1;
  if (state.lastDirection !== null && state.lastDirection !== direction) {
    next.reversals.push({ trial, speed: state.currentSpeed, direction });
  }
  // The first two reversals locate a range. Step sizes then shrink by reversal
  // count, not by elapsed trial index. These values are a candidate protocol.
  const count = next.reversals.length;
  const step = count < 2 ? 0.1 : count < 4 ? 0.05 : 0.025;
  const raw = 10 ** (Math.log10(state.currentSpeed) + (correct ? step : -step));
  const constrained = Math.max(LIMITS.minSpeed, Math.min(LIMITS.maxSpeed, raw));
  if (raw < LIMITS.minSpeed - 1e-10 || raw > LIMITS.maxSpeed + 1e-10) next.boundaryHits += 1;
  next.currentSpeed = precision(constrained);
  next.validTrials = trial;
  next.lastDirection = direction;
  next.lastStepLog10 = step;
  return next;
}

export function shouldFinishAssessment(state) {
  if (!state || !Number.isInteger(state.validTrials) || !Array.isArray(state.reversals)) return false;
  return state.validTrials >= LIMITS.maxTrials || (state.validTrials >= LIMITS.minTrials && state.reversals.length >= LIMITS.minReversals);
}

function explicitlyInvalid(trial) {
  if (!trial || typeof trial !== 'object') return true;
  const reason = trial.invalidReason;
  const hasReason = Array.isArray(reason) ? reason.length > 0 : typeof reason === 'string' ? reason.trim() !== '' : reason !== undefined && reason !== null;
  return trial.valid === false || trial.invalid === true || trial.status === 'invalid' || trial.quality?.valid === false || hasReason;
}

function pendingTrial(trial) {
  return !explicitlyInvalid(trial) && (trial.valid === null || trial.status === 'pending' || trial.correct === undefined || trial.correct === null);
}

function declaredValid(trial) {
  return !explicitlyInvalid(trial) && !pendingTrial(trial);
}

export function trialStatus(trial) {
  if (explicitlyInvalid(trial)) return 'invalid';
  if (pendingTrial(trial)) return 'pending';
  return typeof trial.correct === 'boolean' ? 'valid' : 'invalid';
}

function exportedValidity(trial) {
  const status = trialStatus(trial);
  return status === 'pending' ? null : status === 'valid';
}

function measurementTrial(trial) {
  if (!declaredValid(trial) || typeof trial.correct !== 'boolean') return false;
  const count = trial.targetCount ?? trial.targets?.length ?? 4;
  return Number.isFinite(trial.speed) && trial.speed >= LIMITS.minSpeed && trial.speed <= LIMITS.maxSpeed
    && count === 4 && Number.isInteger(trial.hits) && trial.hits >= 0 && trial.hits <= count
    && trial.correct === (trial.hits === count);
}

export function summarizeAssessment(trials = [], state = null) {
  if (!Array.isArray(trials)) throw new TypeError('Trials must be an array.');
  const valid = trials.filter(measurementTrial);
  const pending = trials.filter(pendingTrial);
  const reversals = Array.isArray(state?.reversals) ? state.reversals : [];
  const usableReversals = reversals.filter(item => Number.isFinite(item.speed) && item.speed >= LIMITS.minSpeed && item.speed <= LIMITS.maxSpeed);
  const boundaryHits = Number.isInteger(state?.boundaryHits) && state.boundaryHits >= 0 ? state.boundaryHits : null;
  const reasons = [];
  if (valid.length < LIMITS.minTrials) reasons.push('Fewer than 30 valid rounds');
  if (valid.length > LIMITS.maxTrials) reasons.push('Valid round count exceeds the protocol maximum');
  if (reversals.length < LIMITS.minReversals) reasons.push('Fewer than eight reversals');
  if (boundaryHits === null) reasons.push('Missing valid staircase boundary data');
  else if (boundaryHits > LIMITS.maxBoundaryHits) reasons.push('Too many hits at the speed bounds');
  if (state?.validTrials !== valid.length) reasons.push('Valid round count is inconsistent with the staircase state');
  if (usableReversals.length !== reversals.length) reasons.push('Some reversal speeds are invalid');
  const tail = usableReversals.slice(-6);
  const stable = reasons.length === 0 && tail.length === 6;
  const estimate = stable ? precision(Math.exp(tail.reduce((sum, item) => sum + Math.log(item.speed), 0) / tail.length)) : null;
  const correctTrials = valid.filter(trial => trial.correct).length;
  const totalHits = valid.reduce((sum, trial) => sum + trial.hits, 0);
  return {
    score: estimate,
    speedEstimate: estimate,
    stable,
    qualityReason: stable ? 'Round, reversal and boundary criteria were met. Reliability still requires validation.' : reasons.join('; '),
    qualityReasons: reasons,
    totalTrials: valid.length,
    validTrials: valid.length,
    invalidTrials: trials.length - valid.length - pending.length,
    pendingTrials: pending.length,
    attemptedTrials: trials.length,
    rawTrials: trials.length,
    correctTrials,
    accuracy: valid.length ? Math.round(correctTrials / valid.length * 100) : 0,
    hitRate: valid.length ? Math.round(totalHits / (valid.length * 4) * 100) : 0,
    totalHits,
    totalTargets: valid.length * 4,
    peakSpeed: valid.length ? Math.max(...valid.map(trial => trial.speed)) : null,
    reversalCount: reversals.length,
    boundaryHits
  };
}

function canonical(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function protocolFields(record = {}) {
  const protocol = record.protocol || {};
  return {
    protocolId: record.protocolId ?? protocol.id ?? null,
    protocolVersion: record.protocolVersion ?? protocol.version ?? null,
    scoringVersion: record.scoringVersion ?? protocol.scoringVersion ?? null,
    motionModelVersion: record.motionModelVersion ?? protocol.motionModelVersion ?? null,
    mode: record.mode ?? protocol.mode ?? 'legacy',
    settings: record.settings ?? protocol.settings ?? {}
  };
}

export function comparisonKey(record = {}) {
  const info = protocolFields(record);
  const settings = info.settings;
  const env = record.environment ?? record.device ?? {};
  const calibrationId = record.calibrationId ?? record.calibration?.id ?? null;
  const legacy = !info.protocolId || !info.protocolVersion;
  const signature = {
    family: legacy ? 'legacy-v1' : 'protocol-v2',
    ...info,
    settings: {
      balls: settings.balls ?? record.protocol?.ballCount ?? 8,
      targets: settings.targets ?? null,
      trials: settings.trials ?? null,
      trackingSeconds: settings.trackingSeconds ?? null,
      speed: settings.speed ?? null
    },
    renderMode: record.renderMode ?? 'perspective-3d',
    inputMethod: record.inputMethod ?? env.inputMethod ?? env.input ?? null,
    calibrationId,
    geometrySignature: record.geometrySignature ?? record.geometry ?? record.calibration?.geometrySignature ?? null,
    // A record without a calibration must not silently compare mobile, desktop,
    // resized or differently operated tasks as one controlled measurement.
    uncalibratedConditions: calibrationId ? null : {
      deviceId: record.deviceId ?? env.deviceId ?? env.id ?? null,
      width: env.viewportWidth ?? env.width ?? env.viewport?.width ?? null,
      height: env.viewportHeight ?? env.height ?? env.viewport?.height ?? null,
      screenWidth: env.screenWidth ?? env.screen?.width ?? null,
      screenHeight: env.screenHeight ?? env.screen?.height ?? null,
      pixelRatio: env.pixelRatio ?? env.devicePixelRatio ?? env.screen?.pixelRatio ?? null,
      inputMethod: record.inputMethod ?? env.inputMethod ?? env.input ?? null
    }
  };
  return (legacy ? 'legacy:' : 'protocol:') + JSON.stringify(canonical(signature));
}

function cell(value) {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return 'n/a';
  if (typeof value === 'object') value = JSON.stringify(value);
  if (typeof value !== 'string') return String(value);
  // Keep one physical TSV line per event. Preserve control characters as
  // visible escapes, and stop spreadsheet programs interpreting text formulas.
  if (/^[\s\u0000-\u001f\u007f-\u009f]*[=+@"-]/u.test(value)) value = "'" + value;
  return value.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

function table(headers, rows) {
  return [headers.join('\t'), ...rows.map(row => headers.map(header => cell(row[header])).join('\t'))].join('\n') + '\n';
}

function list(sessions) {
  if (Array.isArray(sessions)) return sessions;
  if (Array.isArray(sessions?.sessions)) return sessions.sessions;
  throw new TypeError('Expected an array of sessions or a backup containing sessions.');
}

function common(record) {
  const info = protocolFields(record);
  return {
    session_id: record.id,
    app_version: record.appVersion ?? 'legacy',
    protocol_id: info.protocolId ?? 'legacy',
    protocol_version: info.protocolVersion ?? 'legacy',
    scoring_version: info.scoringVersion ?? 'legacy',
    motion_model_version: info.motionModelVersion ?? 'legacy',
    mode: info.mode,
    completed: record.completed,
    render_mode: record.renderMode ?? 'perspective-3d',
    calibration_id: record.calibrationId ?? record.calibration?.id,
    geometry_signature: record.geometrySignature ?? record.geometry,
    started_at: record.startedAt,
    finished_at: record.finishedAt
  };
}

function invalidReason(trial) {
  const reason = trial.invalidReason ?? trial.qualityReason ?? trial.reason ?? trial.quality?.reason ?? trial.quality?.reasons;
  return Array.isArray(reason) ? reason.join('; ') : reason;
}

function seconds(item, session) {
  if (Number.isFinite(item.onset)) return item.onset;
  if (Number.isFinite(item.onsetMs)) return item.onsetMs / 1000;
  if (Number.isFinite(item.startMs)) return item.startMs / 1000;
  if (Number.isFinite(item.timeMs)) return item.timeMs / 1000;
  if (typeof item.startedAt === 'string' && session.startedAt) {
    const value = (Date.parse(item.startedAt) - Date.parse(session.startedAt)) / 1000;
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function duration(item) {
  if (Number.isFinite(item.duration)) return item.duration;
  if (Number.isFinite(item.durationMs)) return item.durationMs / 1000;
  const begin = item.onsetMs ?? item.startMs;
  const end = item.offsetMs ?? item.endMs;
  if (Number.isFinite(begin) && Number.isFinite(end) && end >= begin) return (end - begin) / 1000;
  return null;
}

function exportedFrameStats(trial) {
  const saved = trial.frameStats ?? trial.frameQuality ?? trial.quality?.frameStats;
  const summary = {};
  for (const key of ['intervalCount', 'frameCount', 'totalMs', 'meanIntervalMs', 'medianIntervalMs', 'p95IntervalMs', 'maxGapMs', 'observedFps']) {
    if (Number.isFinite(saved?.[key])) summary[key] = saved[key];
  }
  if (Number.isFinite(trial.simulationMs)) summary.simulationMs = trial.simulationMs;
  const phaseSummaries = {};
  for (const [phase, intervals] of Object.entries(trial.frameIntervals || {})) {
    if (!Array.isArray(intervals)) continue;
    try { phaseSummaries[phase] = summarizeFrames(intervals); }
    catch { phaseSummaries[phase] = { invalid: true }; }
  }
  if (Object.keys(phaseSummaries).length) summary.phaseSummaries = phaseSummaries;
  return Object.keys(summary).length ? summary : null;
}

const COMMON = ['session_id', 'app_version', 'protocol_id', 'protocol_version', 'scoring_version', 'motion_model_version', 'mode', 'completed', 'render_mode', 'calibration_id', 'geometry_signature'];
const TRIAL_HEADERS = [...COMMON, 'started_at', 'finished_at', 'trial_index', 'valid_index', 'trial_status', 'valid', 'invalid_reason', 'motion_seed', 'target_seed', 'target_ids', 'selected_ids', 'speed', 'start_speed', 'target_count', 'hits', 'correct', 'response_time', 'onset', 'duration', 'phase_timing', 'frame_stats', 'staircase_before', 'staircase_after', 'environment', 'note'];

export function exportTrialTSV(sessions) {
  const rows = [];
  for (const session of list(sessions)) {
    let validIndex = 0;
    for (const [index, trial] of (session.trials || []).entries()) {
      const valid = exportedValidity(trial);
      if (valid) validIndex += 1;
      rows.push({
        ...common(session),
        trial_index: trial.index ?? trial.attempt ?? index + 1,
        valid_index: valid ? validIndex : null,
        trial_status: trialStatus(trial),
        valid,
        invalid_reason: invalidReason(trial),
        motion_seed: trial.motionSeed ?? trial.seed,
        target_seed: trial.targetSeed,
        target_ids: trial.targets,
        selected_ids: trial.selected,
        speed: trial.speed,
        start_speed: session.settings?.speed ?? session.protocol?.settings?.speed,
        target_count: trial.targetCount ?? trial.targets?.length ?? session.settings?.targets,
        hits: trial.hits,
        correct: trial.correct,
        response_time: trial.responseSeconds ?? trial.responseTime,
        onset: seconds(trial, session),
        duration: duration(trial),
        phase_timing: trial.phases ?? trial.stages ?? trial.timing,
        frame_stats: exportedFrameStats(trial),
        staircase_before: trial.staircaseBefore ?? trial.stairBefore,
        staircase_after: trial.staircaseAfter ?? trial.stairAfter,
        environment: session.environment ?? session.device,
        note: trial.note ?? session.note
      });
    }
  }
  return table(TRIAL_HEADERS, rows);
}

const EVENT_HEADERS = ['onset', 'duration', 'trial_type', ...COMMON, 'trial_index', 'phase', 'event_type', 'event_source', 'response_time', 'trial_status', 'valid', 'invalid_reason', 'motion_seed', 'details'];

export function exportEventTSV(sessions) {
  const rows = [];
  for (const session of list(sessions)) {
    const seen = new Set();
    function add(event, trial, index, source) {
      const phase = event.phase ?? event.stage ?? (['selection', 'confirm'].includes(event.type) ? 'recall' : null);
      const row = {
        ...common(session),
        onset: seconds(event, session),
        duration: duration(event),
        trial_type: event.trial_type ?? event.type ?? phase ?? 'trial',
        trial_index: event.trialIndex ?? event.trial ?? index,
        phase,
        event_type: event.type ?? 'phase',
        event_source: source,
        response_time: event.responseSeconds ?? event.response_time ?? trial?.responseSeconds,
        trial_status: trial ? trialStatus(trial) : typeof event.valid === 'boolean' ? (event.valid ? 'valid' : 'invalid') : null,
        valid: typeof event.valid === 'boolean' ? event.valid : trial ? exportedValidity(trial) : null,
        invalid_reason: invalidReason(event) ?? (trial ? invalidReason(trial) : null),
        motion_seed: event.motionSeed ?? trial?.motionSeed ?? trial?.seed,
        details: event
      };
      const aliases = ['onset', 'onsetMs', 'startMs', 'timeMs', 'duration', 'durationMs', 'offsetMs', 'endMs', 'trial', 'trialIndex', 'phase', 'stage'];
      const payload = Object.fromEntries(Object.entries(event).filter(([key]) => !aliases.includes(key)));
      // Distinct selections can occur in one millisecond. Include their payload,
      // not only timestamps, while deduplicating the same event copied to both logs.
      const key = JSON.stringify(canonical([row.onset, row.duration, row.trial_type, row.trial_index, row.phase, row.event_type, payload]));
      if (!seen.has(key)) { rows.push(row); seen.add(key); }
    }
    for (const event of session.events || []) add(event, null, null, 'session.events');
    for (const [index, trial] of (session.trials || []).entries()) {
      const phases = Array.isArray(trial.phases) ? trial.phases : Array.isArray(trial.stages) ? trial.stages : [];
      const inputs = Array.isArray(trial.events) ? trial.events : [];
      const attempt = trial.attempt ?? index + 1;
      for (const event of phases) add(event, trial, attempt, Array.isArray(trial.phases) ? 'trial.phases' : 'trial.stages');
      for (const event of inputs) add(event, trial, attempt, 'trial.events');
      if (!phases.length && !inputs.length) {
        // Old backups lack presentation timestamps. Do not invent an onset.
        add({ ...trial, type: 'trial', valid: exportedValidity(trial) }, trial, attempt, 'legacy.trial');
      }
    }
  }
  return table(EVENT_HEADERS, rows);
}

export function exportDataDictionary() {
  const fields = Object.fromEntries([...new Set([...TRIAL_HEADERS, ...EVENT_HEADERS])].map(name => [name, { Description: name.replace(/_/g, ' ') }]));
  Object.assign(fields, {
    onset: { Description: 'Browser-recorded event onset estimate relative to session start. Legacy unavailable times are n/a.', Units: 's' },
    duration: { Description: 'Browser-recorded duration estimate. Unknown durations are n/a; not a physical photodiode measurement.', Units: 's' },
    response_time: { Description: 'Time from recall availability to confirmation, excluding documented pauses when supported by the protocol.', Units: 's' },
    speed: { Description: 'Presented speed in this protocol world units. It is not a calibrated visual angle velocity.' },
    start_speed: { Description: 'Configured starting speed of the session.' },
    target_ids: { Description: 'JSON array of original target ball IDs. IDs are zero-based.' },
    selected_ids: { Description: 'JSON array of selected ball IDs. IDs are zero-based.' },
    correct: { Description: 'True only when all required targets were selected correctly.' },
    valid: { Description: 'Whether the attempt was retained as valid by the application. Pending or unknown validity is n/a; invalid attempts are false and retained.' },
    trial_status: { Description: 'Attempt classification: valid, invalid, or pending. Pending means no completed response and is excluded from both scored and invalid counts.' },
    invalid_reason: { Description: 'Recorded quality or interruption reason; n/a when absent.' },
    frame_stats: { Description: 'JSON compact summary from frameStats/frameQuality with per-phase summaries of frameIntervals. Raw interval arrays remain in the JSON backup and are not copied into this TSV cell. Time fields and simulationMs are milliseconds; observedFps is frames per second.' },
    event_source: { Description: 'Source collection: session.events, trial.phases, trial.stages, trial.events, or legacy.trial. Phase boundaries and input events are both exported; identical events copied across collections are emitted once, retaining the first source.' },
    phase_timing: { Description: 'JSON phase timestamps; onsetMs, offsetMs and durationMs are milliseconds relative to session start.' },
    motion_seed: { Description: 'Seed for deterministic motion generation, interpreted together with motion_model_version.' },
    staircase_before: { Description: 'JSON immutable adaptive staircase state before this response.' },
    staircase_after: { Description: 'JSON immutable adaptive staircase state after this response; invalid responses must not advance it.' }
  });
  return JSON.stringify({
    SchemaVersion: APP_VERSION,
    Format: 'Focus Lab trial and event TSV exports',
    BIDSCompliance: false,
    Description: 'Analysis tables inspired by BIDS event fields. These exports alone are not a validated complete BIDS dataset.',
    MissingValue: 'n/a',
    Escaping: 'Tabs, CR, LF and backslashes are represented as visible backslash escapes. Other control characters and Unicode line separators use four-digit Unicode escapes. Text beginning with a spreadsheet formula marker or quote after optional whitespace or control characters is prefixed with an apostrophe. Cells use literal tab separation.',
    CandidateAssessment: '30 valid trials and 8 reversals minimum, 60 valid trials maximum, at most 3 boundary hits for a reported estimate; last 6 reversals geometric mean. Reliability and validity still require evaluation.',
    fields
  }, null, 2) + '\n';
}
