import { trialStatus } from './protocol.js?v=12';

export const STORAGE_KEY = 'focus-tracker.v1';

const DEFAULT_SETTINGS = Object.freeze({ targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 });
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PHASES = [
  { index: 1, title: 'Build a seated foundation', detail: 'Get comfortable tracking while seated. Keep the viewing distance and mode consistent.' },
  { index: 2, title: 'Develop steady tracking', detail: 'Continue seated practice. Standing on both feet is optional and should feel steady.' },
  { index: 3, title: 'Maintain your routine', detail: 'Continue seated practice. Balance tasks are optional. Return to sitting at any time and progress at your own pace.' }
];

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function validDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Choose a valid date.');
  return date;
}

export function dateKey(value = new Date()) {
  const date = validDate(value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose a valid plan start date.');
  const date = new Date(value + 'T12:00:00');
  if (!Number.isFinite(date.getTime()) || dateKey(date) !== value) throw new Error('Choose a valid plan start date.');
  return date;
}

function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12);
}

function dayNumber(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function defaultData() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    plan: { startDate: dateKey(), weeklyGoal: 6 },
    sessions: []
  };
}

function settingNumber(value, name) {
  if (typeof value === 'string' && value.trim() !== '') value = Number(value);
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be a valid number.`);
  return value;
}

export function normalizeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid practice settings.');
  const targets = settingNumber(input.targets, 'Target count');
  const trials = settingNumber(input.trials, 'Round count');
  const speed = settingNumber(input.speed, 'Starting speed');
  const trackingSeconds = settingNumber(input.trackingSeconds, 'Tracking time');
  if (!Number.isInteger(targets) || targets < 2 || targets > 4) throw new Error('Choose 2 to 4 targets.');
  if (![5, 20].includes(trials)) throw new Error('Choose 5 or 20 rounds.');
  if (speed < 0.1 || speed > 4) throw new Error('Choose a starting speed from 0.1 to 4.');
  if (![5, 8, 12].includes(trackingSeconds)) throw new Error('Choose 5, 8 or 12 seconds of tracking.');
  return { targets, trials, speed, trackingSeconds };
}

function normalizeData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unknown local data format. Export a backup or preserve the original records.');
  if (value.version !== undefined && value.version !== 1) throw new Error('These records use a different version. Please preserve the original records.');
  if (value.sessions !== undefined && !Array.isArray(value.sessions)) throw new Error('Invalid session list. Please preserve the original records.');
  const defaults = defaultData();
  const settings = normalizeSettings({ ...defaults.settings, ...value.settings });
  const plan = { ...defaults.plan, ...value.plan };
  parseDateKey(plan.startDate);
  plan.weeklyGoal = settingNumber(plan.weeklyGoal, 'Weekly goal');
  if (!Number.isInteger(plan.weeklyGoal) || plan.weeklyGoal < 1 || plan.weeklyGoal > 28) throw new Error('Choose between 1 and 28 sessions per week.');
  const sessions = value.sessions || [];
  if (sessions.some(session => !session || typeof session !== 'object' || Array.isArray(session))) {
    throw new Error('Some sessions have an invalid format. Please preserve the original records.');
  }
  return { ...copy(value), version: 1, settings, plan, sessions: copy(sessions) };
}

export function loadData(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') throw new Error('Local storage is unavailable. Check your browser settings.');
  let saved;
  try { saved = storage.getItem(STORAGE_KEY); }
  catch (error) { throw new Error('Cannot read local records. Check your browser storage permissions.'); }
  if (saved === null || saved === undefined) return defaultData();
  let value;
  try { value = JSON.parse(saved); }
  catch (error) { throw new Error('Cannot read local records. Please preserve the original records and check your backup.'); }
  return normalizeData(value);
}

export function saveData(data, storage = globalThis.localStorage) {
  if (!storage || typeof storage.setItem !== 'function') throw new Error('Local storage is unavailable. Check your browser settings.');
  const normalized = normalizeData(data);
  try { storage.setItem(STORAGE_KEY, JSON.stringify(normalized)); }
  catch (error) { throw new Error('Save failed. Check the available browser storage and try again.'); }
  return normalized;
}

export function makeId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'session-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

export function appendSession(session, storage = globalThis.localStorage) {
  validateSessionRecord(session);
  const data = loadData(storage);
  if (!data.sessions.some(previous => previous.id === session.id)) data.sessions.push(copy(session));
  return saveData(data, storage);
}

function validateSessionRecord(session) {
  if (!session || typeof session !== 'object' || Array.isArray(session)
    || typeof session.id !== 'string' || !session.id.trim() || session.id.length > 150) {
    throw new Error('Invalid session ID.');
  }
}

// Checkpoints replace this session only. Always reread storage so settings,
// calibration and records written since the last render are retained.
export function upsertSession(session, storage = globalThis.localStorage) {
  validateSessionRecord(session);
  const data = loadData(storage);
  const index = data.sessions.findIndex(previous => previous.id === session.id);
  if (index === -1) data.sessions.push(copy(session));
  else data.sessions[index] = copy(session);
  return saveData(data, storage);
}

export function adjustSpeed(current, correct, trialIndex) {
  const speed = settingNumber(current, 'Current speed');
  if (speed < 0.1 || speed > 4 || typeof correct !== 'boolean' || !Number.isInteger(trialIndex) || trialIndex < 0) {
    throw new Error('Invalid speed adjustment settings.');
  }
  // This is this app's simplified adaptation rule, not NeuroTracker's threshold algorithm.
  const multiplier = trialIndex < 5 ? 1.15 : trialIndex < 10 ? 1.1 : 1.05;
  const next = correct ? speed * multiplier : speed / multiplier;
  return Math.round(Math.max(0.1, Math.min(4, next)) * 1000) / 1000;
}

export function summarizeSession(trials) {
  if (!Array.isArray(trials)) throw new Error('Invalid trial record.');
  const validTrials = [];
  let invalidTrials = 0;
  for (const trial of trials) {
    if (!trial || typeof trial !== 'object' || Array.isArray(trial)) throw new Error('Invalid trial record.');
    const status = trialStatus(trial);
    if (status === 'valid') validTrials.push(trial);
    else if (status === 'invalid') invalidTrials++;
  }
  const counts = { rawTrials: trials.length, invalidTrials, pendingTrials: trials.length - invalidTrials - validTrials.length };
  if (!validTrials.length) {
    return { score: null, accuracy: 0, totalTrials: 0, correctTrials: 0, peakSpeed: null, totalHits: 0, totalTargets: 0, hitRate: 0, ...counts };
  }
  const normalized = validTrials.map(trial => {
    const speed = settingNumber(trial.speed, 'Trial speed');
    if (speed < 0.1 || speed > 4) throw new Error('Invalid trial data.');
    const targetCount = settingNumber(trial.targetCount, 'Target count');
    const hits = settingNumber(trial.hits, 'Number of hits');
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 8 || !Number.isInteger(hits) || hits < 0 || hits > targetCount) {
      throw new Error('Invalid number of hits in this round.');
    }
    return { speed, correct: trial.correct, targetCount, hits };
  });
  const latterHalf = normalized.slice(Math.floor(normalized.length / 2));
  const score = Math.exp(latterHalf.reduce((total, trial) => total + Math.log(trial.speed), 0) / latterHalf.length);
  const correctTrials = normalized.filter(trial => trial.correct).length;
  const totalHits = normalized.reduce((total, trial) => total + trial.hits, 0);
  const totalTargets = normalized.reduce((total, trial) => total + trial.targetCount, 0);
  return {
    score: Math.round(score * 1000) / 1000,
    accuracy: Math.round(correctTrials / normalized.length * 100),
    totalTrials: normalized.length,
    correctTrials,
    peakSpeed: Math.max(...normalized.map(trial => trial.speed)),
    totalHits,
    totalTargets,
    hitRate: Math.round(totalHits / totalTargets * 100),
    ...counts
  };
}

function validSavedSummary(summary) {
  return summary && typeof summary === 'object' && !Array.isArray(summary)
    && (summary.score === null || (Number.isFinite(summary.score) && summary.score >= 0))
    && Number.isInteger(summary.totalTrials) && summary.totalTrials >= 0;
}

export function sessionSummary(session) {
  if (!session || typeof session !== 'object') return null;
  // A threshold estimate and a practice speed average are different measures.
  // In particular, a deliberately unreported assessment threshold stays null.
  if (session.mode === 'assessment') {
    if (!validSavedSummary(session.summary)) return null;
    const summary = copy(session.summary);
    if (summary.stable === false || session.quality?.comparable === false || session.completed === false) {
      summary.stable = false;
      summary.score = null;
      summary.speedEstimate = null;
    }
    return summary;
  }
  // Keep previously saved v1 results exactly as recorded. Derive the original
  // index only for legacy records that never contained a usable summary.
  if (isLegacy(session) && validSavedSummary(session.summary)) return copy(session.summary);
  if (Array.isArray(session.trials) && session.trials.length) {
    try { return summarizeSession(session.trials); }
    catch (error) { return null; }
  }
  const summary = session.summary || session;
  if (!validSavedSummary(summary) || summary.totalTrials < 1) return null;
  return copy(summary);
}

function finishedTime(session) {
  const value = session.finishedAt || session.completedAt || session.createdAt;
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function completedSessions(data) {
  const activeId = typeof data.activeSession === 'string' ? data.activeSession : data.activeSession?.id;
  return (data.sessions || []).map(session => ({ session, summary: sessionSummary(session), finished: finishedTime(session) }))
    .filter(entry => entry.summary && entry.finished && entry.session.completed !== false
      && entry.session.active !== true && (!activeId || entry.session.id !== activeId)
      && !['aborted', 'cancelled', 'running', 'partial', 'incomplete', 'active', 'paused', 'interrupted', 'pending'].includes(entry.session.status))
    .sort((left, right) => left.finished.getTime() - right.finished.getTime());
}

function isLegacy(session) {
  return session.mode === undefined && session.protocolVersion === undefined
    && session.scoringVersion === undefined && session.comparisonKey === undefined;
}

function isCore(entry) {
  if (entry.session.mode === 'assessment') return false;
  const practice = entry.session.mode === 'practice' || isLegacy(entry.session);
  return practice && entry.summary.totalTrials === 20 && (!entry.session.settings || entry.session.settings.trials === 20);
}

const GROUP_FIELDS = ['mode', 'protocolVersion', 'scoringVersion'];
const SETTING_FIELDS = ['targets', 'trials', 'trackingSeconds', 'speed'];

function comparisonGroup(entry) {
  const record = entry.session;
  if (typeof record.comparisonKey === 'string' && record.comparisonKey.trim()) {
    if (!['practice', 'assessment'].includes(record.mode)) return null;
    return Object.fromEntries(['comparisonKey', ...GROUP_FIELDS].filter(key => record[key] !== undefined).map(key => [key, record[key]]));
  }
  if (!isLegacy(record) || !record.settings) return null;
  // Do not give old records with unknown starting speed a guessed default.
  if (!SETTING_FIELDS.every(key => Number.isFinite(record.settings[key]))
    || record.settings.speed < 0.1 || record.settings.speed > 4) return null;
  return Object.fromEntries(SETTING_FIELDS.map(key => [key, record.settings[key]]));
}

function hasComparableScore(entry) {
  return entry.session.quality?.comparable !== false && Number.isFinite(entry.summary.score)
    && entry.summary.score >= 0 && entry.summary.totalTrials > 0 && comparisonGroup(entry) !== null;
}

export function getStats(data, configuration = DEFAULT_SETTINGS) {
  const entries = completedSessions(data);
  const eligible = entries.filter(hasComparableScore);
  const options = configuration && typeof configuration === 'object' ? configuration : DEFAULT_SETTINGS;
  let comparable;
  if (Object.hasOwn(options, 'comparisonKey')) {
    const matching = eligible.filter(entry => typeof options.comparisonKey === 'string' && options.comparisonKey.trim()
      && entry.session.comparisonKey === options.comparisonKey
      && GROUP_FIELDS.every(key => !Object.hasOwn(options, key) || entry.session[key] === options[key]));
    // A malformed or reused key cannot merge different modes or score versions.
    const anchor = matching.at(-1)?.session;
    comparable = anchor ? matching.filter(entry => GROUP_FIELDS.every(key => entry.session[key] === anchor[key])) : [];
  } else {
    const settings = { ...DEFAULT_SETTINGS, ...options };
    comparable = eligible.filter(entry => isLegacy(entry.session)
      && SETTING_FIELDS.every(key => entry.session.settings?.[key] === settings[key]));
  }
  const scores = comparable.map(entry => entry.summary.score);
  const seconds = entries.reduce((total, entry) => total + Math.max(0, Number(entry.session.durationSeconds) || 0), 0);
  return {
    totalSessions: entries.length,
    coreSessions: entries.filter(isCore).length,
    practiceSessions: entries.filter(entry => entry.session.mode === 'practice' || isLegacy(entry.session)).length,
    assessmentSessions: entries.filter(entry => entry.session.mode === 'assessment').length,
    quickSessions: entries.filter(entry => (entry.session.mode === 'practice' || isLegacy(entry.session)) && entry.summary.totalTrials === 5).length,
    comparableSessions: comparable.length,
    latestGroup: eligible.length ? comparisonGroup(eligible.at(-1)) : null,
    lastScore: scores.length ? scores[scores.length - 1] : null,
    bestScore: scores.length ? Math.max(...scores) : null,
    minutes: Math.round(seconds / 60),
    trend: comparable.map(entry => ({
      id: entry.session.id,
      date: dateKey(entry.finished),
      finishedAt: entry.finished.toISOString(),
      score: entry.summary.score,
      accuracy: entry.summary.accuracy,
      hitRate: entry.summary.hitRate ?? null,
      settings: { ...entry.session.settings },
      mode: entry.session.mode || 'legacy',
      protocolVersion: entry.session.protocolVersion ?? null,
      scoringVersion: entry.session.scoringVersion ?? null,
      comparisonKey: entry.session.comparisonKey ?? null,
      quality: entry.session.quality ? copy(entry.session.quality) : null
    }))
  };
}

export function getPlan(data, now = new Date()) {
  const today = validDate(now);
  const start = parseDateKey(data.plan.startDate);
  const startNumber = dayNumber(start);
  const todayNumber = dayNumber(today);
  const elapsedDays = todayNumber - startNumber;
  const day = Math.max(0, Math.min(90, elapsedDays + 1));
  const phaseIndex = day > 60 ? 2 : day > 30 ? 1 : 0;
  const week = Math.max(1, Math.min(13, Math.floor(elapsedDays / 7) + 1));
  const entries = completedSessions(data);
  const core = entries.filter(isCore);
  const withinPlan = entry => {
    const number = dayNumber(entry.finished);
    return number >= startNumber && number < startNumber + 90 && number <= todayNumber;
  };
  const calendarMonday = addDays(today, -((today.getDay() + 6) % 7));
  const mondayNumber = dayNumber(calendarMonday);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(calendarMonday, index);
    const key = dateKey(date);
    const inPlan = dayNumber(date) >= startNumber && dayNumber(date) < startNumber + 90;
    const daily = entries.filter(entry => dateKey(entry.finished) === key);
    return {
      date: key,
      label: DAY_NAMES[date.getDay()],
      planned: inPlan && [1, 3, 5].includes(date.getDay()),
      completed: daily.filter(isCore).length,
      sessionCount: daily.length
    };
  });
  const goal = data.plan.weeklyGoal;
  const weeks = Array.from({ length: 13 }, (_, index) => {
    const first = addDays(start, index * 7);
    const last = addDays(start, Math.min(89, index * 7 + 6));
    const firstNumber = dayNumber(first);
    const lastNumber = dayNumber(last);
    return {
      index: index + 1,
      start: dateKey(first),
      end: dateKey(last),
      completed: core.filter(entry => withinPlan(entry) && dayNumber(entry.finished) >= firstNumber && dayNumber(entry.finished) <= lastNumber).length,
      planned: goal
    };
  });
  return {
    day,
    phase: { ...PHASES[phaseIndex] },
    week,
    completed: core.filter(entry => withinPlan(entry) && dayNumber(entry.finished) >= mondayNumber && dayNumber(entry.finished) < mondayNumber + 7).length,
    goal,
    days,
    weeks,
    reviews: [30, 60, 90].map(reviewDay => ({ day: reviewDay, date: dateKey(addDays(start, reviewDay - 1)), due: elapsedDays + 1 >= reviewDay })),
    elapsedDone: elapsedDays >= 90,
    started: elapsedDays >= 0
  };
}
