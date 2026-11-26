export const STORAGE_KEY = 'focus-tracker.v1';

const DEFAULT_SETTINGS = Object.freeze({ targets: 4, trials: 20, speed: 0.8, trackingSeconds: 8 });
const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const PHASES = [
  { index: 1, title: '建立坐姿基础', detail: '先在舒适坐姿中熟悉追踪。保持屏幕距离与训练模式一致。' },
  { index: 2, title: '巩固稳定追踪', detail: '继续坐姿训练。双脚站立是可选附加任务，能稳定控制时再尝试。' },
  { index: 3, title: '保持训练节奏', detail: '继续坐姿训练。平衡任务为可选项，可随时回到坐姿，不必按日期强行进阶。' }
];

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function validDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('日期无效，请重新选择。');
  return date;
}

export function dateKey(value = new Date()) {
  const date = validDate(value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('计划开始日期无效。');
  const date = new Date(value + 'T12:00:00');
  if (!Number.isFinite(date.getTime()) || dateKey(date) !== value) throw new Error('计划开始日期无效。');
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
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name}需填写有效数字。`);
  return value;
}

export function normalizeSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('训练设置无效。');
  const targets = settingNumber(input.targets, '目标数量');
  const trials = settingNumber(input.trials, '训练轮数');
  const speed = settingNumber(input.speed, '起始速度');
  const trackingSeconds = settingNumber(input.trackingSeconds, '追踪时长');
  if (!Number.isInteger(targets) || targets < 2 || targets > 4) throw new Error('目标数量请选择2至4个。');
  if (![5, 20].includes(trials)) throw new Error('训练轮数请选择5轮或20轮。');
  if (speed < 0.1 || speed > 4) throw new Error('起始速度请选择0.1至4之间的数值。');
  if (![5, 8, 12].includes(trackingSeconds)) throw new Error('追踪时长请选择5、8或12秒。');
  return { targets, trials, speed, trackingSeconds };
}

function normalizeData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('本机记录格式无法识别，请先导出或保留原记录。');
  if (value.version !== undefined && value.version !== 1) throw new Error('本机记录来自其他版本，请保留原记录。');
  if (value.sessions !== undefined && !Array.isArray(value.sessions)) throw new Error('训练记录列表格式无效，请保留原记录。');
  const defaults = defaultData();
  const settings = normalizeSettings({ ...defaults.settings, ...value.settings });
  const plan = { ...defaults.plan, ...value.plan };
  parseDateKey(plan.startDate);
  plan.weeklyGoal = settingNumber(plan.weeklyGoal, '每周目标');
  if (!Number.isInteger(plan.weeklyGoal) || plan.weeklyGoal < 1 || plan.weeklyGoal > 28) throw new Error('每周训练目标请选择1至28次。');
  const sessions = value.sessions || [];
  if (sessions.some(session => !session || typeof session !== 'object' || Array.isArray(session))) {
    throw new Error('部分训练记录格式无效，请保留原记录。');
  }
  return { ...copy(value), version: 1, settings, plan, sessions: copy(sessions) };
}

export function loadData(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') throw new Error('本机存储不可用，请检查浏览器设置。');
  let saved;
  try { saved = storage.getItem(STORAGE_KEY); }
  catch (error) { throw new Error('无法读取本机训练记录，请检查浏览器存储权限。'); }
  if (saved === null || saved === undefined || saved === '') return defaultData();
  let value;
  try { value = JSON.parse(saved); }
  catch (error) { throw new Error('本机训练记录无法读取，请保留原记录并检查备份。'); }
  return normalizeData(value);
}

export function saveData(data, storage = globalThis.localStorage) {
  if (!storage || typeof storage.setItem !== 'function') throw new Error('本机存储不可用，请检查浏览器设置。');
  const normalized = normalizeData(data);
  try { storage.setItem(STORAGE_KEY, JSON.stringify(normalized)); }
  catch (error) { throw new Error('保存失败，请检查浏览器存储空间后重试。'); }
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
    throw new Error('训练记录编号无效。');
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
  const speed = settingNumber(current, '当前速度');
  if (speed < 0.1 || speed > 4 || typeof correct !== 'boolean' || !Number.isInteger(trialIndex) || trialIndex < 0) {
    throw new Error('调速参数无效。');
  }
  // This is this app's simplified adaptation rule, not NeuroTracker's threshold algorithm.
  const multiplier = trialIndex < 5 ? 1.15 : trialIndex < 10 ? 1.1 : 1.05;
  const next = correct ? speed * multiplier : speed / multiplier;
  return Math.round(Math.max(0.1, Math.min(4, next)) * 1000) / 1000;
}

export function summarizeSession(trials) {
  if (!Array.isArray(trials)) throw new Error('训练轮次记录无效。');
  const explicitlyInvalid = trial => trial.valid === false || trial.status === 'invalid'
    || (typeof trial.invalidReason === 'string' ? trial.invalidReason.trim().length > 0 : !!trial.invalidReason);
  const validTrials = trials.filter(trial => {
    if (!trial || typeof trial !== 'object' || Array.isArray(trial)) throw new Error('训练轮次记录无效。');
    return !explicitlyInvalid(trial) && typeof trial.correct === 'boolean';
  });
  const invalidTrials = trials.filter(explicitlyInvalid).length;
  const counts = { rawTrials: trials.length, invalidTrials, pendingTrials: trials.length - invalidTrials - validTrials.length };
  if (!validTrials.length) {
    return { score: null, accuracy: 0, totalTrials: 0, correctTrials: 0, peakSpeed: null, totalHits: 0, totalTargets: 0, hitRate: 0, ...counts };
  }
  const normalized = validTrials.map(trial => {
    const speed = settingNumber(trial.speed, '轮次速度');
    if (speed < 0.1 || speed > 4) throw new Error('训练轮次数据无效。');
    const targetCount = settingNumber(trial.targetCount, '目标数量');
    const hits = settingNumber(trial.hits, '命中数量');
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 8 || !Number.isInteger(hits) || hits < 0 || hits > targetCount) {
      throw new Error('训练轮次命中数量无效。');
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
    return validSavedSummary(session.summary) ? copy(session.summary) : null;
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
