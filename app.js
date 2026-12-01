import { STORAGE_KEY, loadData, defaultData, getPlan, getStats, dateKey, sessionSummary } from './model.js?v=12';
import { createLocalWriter, mergeEditedFields } from './local-writes.js?v=12';
import { REASONS } from './session.js?v=12';
import { TrainingView } from './training-ui.js?v=12';
import { openReplay } from './replay.js?v=11';
import { exportTrialTSV, exportEventTSV, exportDataDictionary, trialStatus } from './protocol.js?v=12';
import { t, applyStatic } from './i18n.js?v=10';
import { destroyTour } from './tour.js?v=10';
import { createHomeFilm } from './home-film.js?v=11';

const main = document.querySelector('#main-content');
const homeFilm = createHomeFilm(document.querySelector('#focus-film'), { loadMotion });
const playIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.5v13l10-6.5z"/></svg>';
let data;
let storageError = '';
try { data = loadData(); } catch (error) { data = defaultData(); storageError = error.message; }
let route = '';
let trainingView = null;
let savedResult = null;
let replay = null;
const unsavedRecords = new Map();
const writer = createLocalWriter();
let finalSavePending = false;
let leavingFor = null;
let toastTimer;
let pageMotion = null;
let returnFocus = null;
let primaryObserver = null;
const routeKeys = { home: 'routeHome', dashboard: 'routeDashboard', training: 'routeTraining', history: 'routeHistory', plan: 'routePlan', guide: 'routeGuide', result: 'routeResult' };
function reducedMotion() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

function escape(value) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function measurement(value, suffix = '') {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return Number.isFinite(number) ? String(number) + suffix : '—';
}
function fixed(value) { return Number.isFinite(value) ? value.toFixed(2) : '—'; }
function formatDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
}
function notice(message) { return message ? `<div class="notice error" role="alert">${escape(message)}</div>` : ''; }
function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3500);
}
async function persist(change) {
  data = await writer.update(change);
  storageError = '';
}
function freshData() {
  if (storageError) throw new Error(storageError);
  return loadData();
}
function heading(title, description, right = '') {
  return `<div class="page-heading"><div><div class="eyebrow">YOUR DAILY FOCUS</div><h1>${title}</h1><p>${description}</p></div>${right}</div>`;
}
function ballArtwork() {
  const balls = [[15,23,39],[49,9,43],[77,34,31],[27,61,32],[65,70,44],[11,78,24],[49,43,27],[81,83,26]];
  return `<div class="hero-balls" aria-hidden="true"><div class="hero-box"></div>${balls.map(([left,top,size]) => `<i class="hero-ball" style="left:${left}%;top:${top}%;width:${size}px;height:${size}px"></i>`).join('')}<span class="hero-cross">+</span></div>`;
}
function chart(sessions, id = '') {
  if (!sessions.length) return `<div class="chart-empty"><strong>Your first curve starts here</strong><p>After a saved session, matching conditions appear here.</p><button class="button secondary small" data-action="quick">Try 5 rounds</button></div>`;
  const values = sessions.slice(-12).map(item => ({ ...item, score: item.score ?? item.summary?.score ?? null }));
  const scored = values.map(item => item.score).filter(Number.isFinite);
  const high = Math.max(1, ...(scored.length ? scored : [1])) * 1.15;
  const width = 680, height = 150, pad = 24;
  const points = values.map((item, index) => [values.length === 1 ? width / 2 : pad + index * (width - pad * 2) / (values.length - 1), Number.isFinite(item.score) ? height - item.score / high * (height - 25) : height - 8]);
  const line = points.map(point => point.join(',')).join(' ');
  const marks = points.map(([x, y], index) => {
    const item = values[index];
    const tip = `${formatDate(item.finishedAt)} · ${modeLabel(item)} · ${Number.isFinite(item.score) ? fixed(item.score) : 'Empty'}`;
    return `<g class="chart-point" tabindex="0" role="button" data-tip="${escape(tip)}" transform="translate(${x} ${y})"><circle r="12" fill="transparent"/><circle r="4" fill="var(--accent)"/><text y="-14" text-anchor="middle" fill="var(--ink)" font-size="10">${Number.isFinite(item.score) ? fixed(item.score) : '·'}</text></g>`;
  }).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${width} 178" role="img" aria-label="Recent comparable scores">${[30, 70, 110, 150].map(y => `<line x1="12" y1="${y}" x2="668" y2="${y}" stroke="var(--line)"/>`).join('')}<defs><linearGradient id="area${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs><polygon points="${points[0][0]},155 ${line} ${points.at(-1)[0]},155" fill="url(#area${id})"/><polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${marks}</svg><p class="chart-readout" aria-live="polite"></p><div class="chart-labels"><span>${formatDate(values[0].finishedAt)}</span><span>Same protocol, start speed, and display</span><span>${formatDate(values.at(-1).finishedAt)}</span></div>`;
}
function bindChart(root) {
  const points = [...root.querySelectorAll('[data-tip]')];
  const readout = root.querySelector('.chart-readout');
  if (!readout || !points.length) return;
  const show = point => {
    points.forEach(item => item.classList.toggle('is-active', item === point));
    readout.textContent = point.dataset.tip;
  };
  points.forEach((point, index) => {
    point.addEventListener('click', () => show(point));
    point.addEventListener('focus', () => show(point));
    point.addEventListener('keydown', event => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      points[index + (event.key === 'ArrowRight' ? 1 : -1)]?.focus();
    });
  });
}
function steps() {
  return `<div class="guide-strip"><div class="guide-step"><span class="step-num">1</span><div><strong>Identify the targets</strong><p>Remember the highlighted spheres.</p></div></div><div class="guide-step"><span class="step-num">2</span><div><strong>Track their movement</strong><p>Keep following the targets after the highlight fades.</p></div></div><div class="guide-step"><span class="step-num">3</span><div><strong>Recall and select</strong><p>When the spheres stop, select the original targets.</p></div></div></div>`;
}
function renderDashboard() {
  const baseStats = getStats(data);
  const stats = getStats(data, baseStats.latestGroup || undefined);
  const measured = stats.latestGroup?.mode === 'assessment';
  const plan = getPlan(data);
  main.innerHTML = heading('Training overview', 'Review your sessions and see how your tracking speed changes over time.', '<button class="button secondary small" data-action="assess">Controlled session</button>') + notice(storageError) + `
    <div class="dashboard-layout"><div>
      <section class="hero-card"><div class="hero-copy"><span class="tag">MULTIPLE OBJECT TRACKING</span><h2>Track the targets.<br>Find them again.</h2><p>Remember the highlighted spheres and follow them as they move.<br>The speed adjusts after each round.</p><button class="button" data-action="train">${playIcon} Start practice</button></div>${ballArtwork()}</section>
      <div class="metrics-row"><div class="metric-card"><div class="metric-label">${measured ? 'Latest comparable assessment' : 'Latest comparable practice'}</div><div class="metric-value">${fixed(stats.lastScore)}<small>${measured ? 'threshold' : 'speed index'}</small></div><div class="metric-foot">Matched by setup and scoring version</div></div><div class="metric-card"><div class="metric-label">Sessions completed</div><div class="metric-value">${stats.totalSessions}<small>sessions</small></div><div class="metric-foot">Practice and controlled sessions are tracked separately.</div></div><div class="metric-card"><div class="metric-label">Time in practice</div><div class="metric-value">${Math.round(stats.minutes)}<small>min</small></div><div class="metric-foot">Time spent in completed sessions</div></div></div>
      <section class="panel chart-panel"><div class="panel-title"><h2>Speed over time</h2><button class="text-link" data-action="history">View all records</button></div>${chart(stats.trend, 'dashboard')}</section>
    </div><div class="week-panel">
      <section class="panel"><div class="panel-title"><h2>This week</h2><span>Weekly goal</span></div><div class="week-count">${plan.completed}<small> / ${plan.goal} sessions</small></div><p class="caption">Complete standard sessions to reach your goal.</p><div class="meter"><i style="width:${Math.min(100, plan.completed / plan.goal * 100)}%"></i></div><div class="week-days">${plan.days.map(day => `<div class="week-day"><div class="day-circle ${day.planned ? 'planned' : ''} ${day.completed ? 'done' : ''} ${day.date === dateKey(new Date()) ? 'today' : ''}">${day.completed ? '✓' : day.date.slice(8)}</div>${day.label}</div>`).join('')}</div></section>
      <section class="panel"><div class="panel-title"><h2>90-day plan</h2><span>Day ${plan.day}</span></div><div class="plan-stage"><div class="stage-graphic">◎</div><div><strong>${escape(plan.phase.title)}</strong><p>Week ${plan.week} of 13</p></div></div><p class="caption">Start seated and keep a note of how each session feels.</p><button class="button secondary wide" data-action="plan">View my plan</button></section>
      <div class="caption" style="padding:0 4px">New here? Try five rounds to learn the rules.<br><button class="text-link" data-action="quick">Try five rounds</button> <span>· About 1–2 min</span></div>
    </div></div>${steps()}`;
  bindChart(main);
}
function saveRecord(record) {
  const { persisted, saveError, ...snapshot } = record;
  return persist(next => {
    const index = next.sessions.findIndex(item => item.id === snapshot.id);
    if (index < 0) next.sessions.push(snapshot);
    else {
      // Notes can be edited in another tab while this session is running.
      snapshot.note = next.sessions[index].note ?? snapshot.note;
      next.sessions[index] = snapshot;
    }
    if (!['complete', 'partial'].includes(snapshot.status)) next.activeSession = { id: snapshot.id };
    else if ((next.activeSession?.id ?? next.activeSession) === snapshot.id) next.activeSession = null;
  });
}
function renderTraining() {
  const viewData = data;
  trainingView = new TrainingView({ container: main, data: viewData, heading, steps, toast,
    onSavePreferences: patch => {
      const original = { ...viewData.settings };
      const originalMode = viewData.trainingMode;
      const originalCalibration = viewData.calibration?.id;
      return persist(next => {
        if (patch.settings) next.settings = mergeEditedFields(next.settings, original, patch.settings);
        if (patch.trainingMode) {
          next.trainingMode = mergeEditedFields({ mode: next.trainingMode }, { mode: originalMode }, { mode: patch.trainingMode }).mode;
        }
        if (patch.calibration) {
          if (next.calibration?.id !== originalCalibration && next.calibration?.id !== patch.calibration.id) {
            throw new Error('Another tab changed the display calibration. Reopen training to review it before calibrating again.');
          }
          next.calibration = patch.calibration;
        }
      }).then(() => { viewData.trainingMode = data.trainingMode; });
    },
    onCheckpoint: saveRecord,
    onQuit: () => askLeave('dashboard'),
    onFinished: async record => {
      savedResult = record;
      finalSavePending = true;
      unsavedRecords.set(record.id, record);
      document.querySelector('#confirm-dialog').close();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      document.querySelector('#quit-button').disabled = true;
      document.querySelector('#pause-button').disabled = true;
      document.querySelector('#training-save-status').textContent = 'Saving your session…';
      try {
        await saveRecord(record);
        record.persisted = true;
        record.note = data.sessions.find(item => item.id === record.id)?.note ?? record.note;
        unsavedRecords.delete(record.id);
      } catch (error) { record.persisted = false; record.saveError = error.message; }
      finally { finalSavePending = false; }
      const destination = leavingFor || 'result';
      leavingFor = null;
      navigate(savedResult.persisted === false ? 'result' : destination);
    }
  });
}
function askLeave(next) {
  if (!trainingView?.active) return navigate(next);
  leavingFor = next;
  returnFocus = document.activeElement;
  trainingView.pause();
  document.querySelector('#confirm-dialog').showModal();
}
function restoreFocus() {
  const target = returnFocus;
  returnFocus = null;
  if (target && document.contains(target)) target.focus();
}
function stopSessionAndLeave() { trainingView?.finish(); }
function summaryFor(record) {
  return sessionSummary(record) || {};
}
// Older records stored explanatory text in Chinese. Translate it only for display.
const legacyReasons = new Map([
  ['有效轮数不足30轮', 'Fewer than 30 valid rounds'],
  ['有效轮数超出候选协议上限', 'Valid round count exceeds the protocol maximum'],
  ['反转数量不足8次', 'Fewer than eight reversals'],
  ['缺少有效的阶梯边界记录', 'Missing valid staircase boundary data'],
  ['触及速度上下限过多', 'Too many hits at the speed bounds'],
  ['有效轮数与阶梯状态不一致', 'Valid round count is inconsistent with the staircase state'],
  ['部分反转速度记录无效', 'Some reversal speeds are invalid'],
  ['满足当前候选协议的轮数、反转与边界规则；可靠性尚待验证。', 'Round, reversal and boundary criteria were met. Reliability still requires validation.'],
  ['本次测评未完成，阈值留空。', 'The controlled session was incomplete. No threshold is available.'],
  ['显示条件发生变化，阈值留空。', 'Display conditions changed. No threshold is available.']
]);
function displayQualityReason(reason) {
  if (typeof reason !== 'string') return '';
  return legacyReasons.get(reason) ?? reason.split('；').map(part => legacyReasons.get(part) ?? part).join('; ');
}
function completeRecord(record) {
  if (record.completed === false || record.active === true
    || ['aborted', 'cancelled', 'running', 'partial', 'incomplete', 'active', 'paused', 'interrupted', 'pending'].includes(record.status)) return false;
  const activeId = typeof data.activeSession === 'string' ? data.activeSession : data.activeSession?.id;
  // A finished in-memory result can supersede its last persisted checkpoint.
  return !activeId || activeId !== record.id || unsavedRecords.get(record.id) === record;
}
function modeLabel(record) { return record.mode === 'assessment' ? 'Controlled session' : record.mode === 'practice' ? record.settings?.trials === 5 ? '5-round trial' : 'Practice' : 'Earlier record'; }
function renderHistory(filter = 'all') {
  const sessions = [...data.sessions].reverse().filter(item => filter === 'all' || (filter === 'legacy' ? !item.mode : item.mode === filter));
  const empty = data.sessions.length
    ? `<div class="empty-table"><strong>No records in this category</strong><p>Try all records. Your saved data is still here.</p><button class="button secondary" id="clear-history-filter">View all records</button></div>`
    : `<div class="empty-table"><strong>Your first practice starts your record</strong><p>After practice, find your result, notes, and rounds here. Records stay in this browser.</p><button class="button" data-action="quick">Try 5 rounds</button></div>`;
  main.innerHTML = heading('Session history', 'Review practice, controlled sessions and earlier records.', '<button class="button secondary small" data-action="export">Back up JSON</button>') + notice(storageError) + `
    <div class="export-row"><div class="setting-field"><label for="history-mode">Record type</label><select id="history-mode"><option value="all">All records</option><option value="practice">Practice</option><option value="assessment">Controlled session</option><option value="legacy">Earlier records</option></select><p class="caption">Filtering changes the list only. Saved records stay as they are.</p></div><div class="export-actions"><button class="button ghost small" data-action="export-trials">Export trials</button><button class="button ghost small" data-action="export-events">Export events</button><button class="button ghost small" data-action="export-dictionary">Data dictionary</button></div></div>
    <section class="panel"><div class="panel-title"><h2>Records on this device</h2><span>${sessions.length} records</span></div>${sessions.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type / status</th><th>Valid / excluded</th><th>Speed result</th><th>All correct</th><th>Details</th></tr></thead><tbody>${sessions.map(item => { const summary = summaryFor(item); const complete = completeRecord(item); return `<tr><td>${formatDate(item.finishedAt || item.updatedAt || item.startedAt)}</td><td><span class="status-pill ${complete ? item.mode === 'assessment' ? 'quick' : '' : 'partial'}">${modeLabel(item)}</span><div class="caption">${complete ? item.quality?.comparable === false ? 'Display changed · excluded from trend' : 'Complete' : 'Incomplete'}</div></td><td>${measurement(summary.totalTrials)} / ${measurement(summary.invalidTrials)}</td><td>${complete ? fixed(summary.score) : '—'}<div class="caption">${item.mode === 'assessment' ? summary.stable === true && complete ? 'Candidate threshold' : 'Insufficient data for an estimate' : 'Practice speed index'}</div></td><td>${measurement(summary.accuracy, '%')}</td><td><button class="text-link" data-result="${escape(item.id)}">View details</button></td></tr>`; }).join('')}</tbody></table></div>` : empty}</section><div class="notice">Earlier scores keep their original values. Trends group sessions by mode, starting speed, protocol, scoring version and display conditions. Trial exports include excluded attempts.</div>`;
  document.querySelector('#history-mode').value = filter;
  document.querySelector('#history-mode').addEventListener('change', event => renderHistory(event.target.value));
  document.querySelector('#clear-history-filter')?.addEventListener('click', () => renderHistory('all'));
}
function renderResult() {
  const result = savedResult;
  if (!result) { navigate('history'); return; }
  const summary = summaryFor(result);
  const complete = completeRecord(result);
  const assessment = result.mode === 'assessment';
  const trials = Array.isArray(result.trials) ? result.trials : [];
  const valid = trials.filter(trial => trialStatus(trial) === 'valid');
  const scoreReady = complete && Number.isFinite(summary.score);
  const status = !complete ? 'This record is not finished.' : assessment ? summary.stable === true && result.quality?.comparable !== false ? 'This session met the estimate rules.' : 'The estimate conditions were not met.' : 'Practice session complete.';
  const detail = assessment ? 'The threshold uses this version’s candidate rules and still needs separate validation.' : 'The speed index comes from the valid rounds.';
  const geometry = result.environment?.geometry;
  const saved = result.persisted === false ? false : result.persisted === true || data.sessions.some(item => item.id === result.id);
  const same = result.comparisonKey && result.quality?.comparable !== false ? getStats(data, { comparisonKey: result.comparisonKey }).trend : [];
  const compare = result.quality?.comparable === false || !result.comparisonKey
    ? 'Conditions or versions differ, so this result is not compared.'
    : same.length < 2 ? t('notEnough') : `${same.length} matching records.`;
  const qualityReason = displayQualityReason(summary.qualityReason);
  const emptyReason = scoreReady ? '' : escape(qualityReason || (!complete ? 'This session is unfinished, so the value stays empty.' : t('emptyEstimate')));
  const scoreLabel = assessment ? t('threshold') : t('practiceIndex');
  main.innerHTML = heading(status, detail, `<button class="button secondary small" data-action="${assessment ? 'assess' : 'train'}">${assessment ? 'Run it again' : 'Practice again'}</button>`) + `
    <section class="result-block" id="result-now"><h2>${t('resultNow')}</h2><section class="results-hero"><div><span class="tag">${assessment ? 'ASSESSMENT' : result.mode ? 'PRACTICE' : 'EARLIER'}</span><h2 style="margin-top:15px">${modeLabel(result)}</h2><p>${formatDate(result.finishedAt || result.updatedAt || result.startedAt)}</p></div><div class="results-metrics"><div><strong>${scoreReady ? fixed(summary.score) : 'Empty'}</strong><span>${scoreLabel}</span></div><div><strong>${measurement(summary.totalTrials)}</strong><span>${t('validRounds')}</span></div><div><strong>${measurement(summary.invalidTrials)}</strong><span>${t('excludedRounds')}</span></div><div><strong>${measurement(summary.accuracy, '<small>%</small>')}</strong><span>${t('accuracy')}</span></div></div></section><p class="caption">${saved ? t('savedOk') : t('savedNo')}</p></section>
    <section class="result-block" id="result-why"><h2>${t('resultWhy')}</h2>
    ${scoreReady ? '' : `<div class="notice">${emptyReason}</div>`}
    ${assessment && scoreReady ? `<div class="notice">${escape(qualityReason)}${result.quality?.comparable === false ? ' Display conditions changed, so this stays out of the trend.' : ''}</div>` : result.quality?.comparable === false ? `<div class="notice">Display conditions changed. The practice result is kept and left out of the trend.</div>` : ''}
    <p class="caption">${compare}</p></section>
    <div id="result-save-state">${result.persisted === false ? notice(typeof result.saveError === 'string' ? 'The result is not saved yet. ' + result.saveError : 'The result is not saved yet.') + `<div class="export-actions section-gap"><button class="button" id="retry-save">Retry save</button><button class="button secondary" id="download-unsaved">Download this record</button></div>` : ''}</div>
    <section class="result-block" id="result-next"><h2>${t('resultNext')}</h2>
    <div class="dashboard-layout section-gap"><section class="panel"><div class="panel-title"><h2>Speed by valid round</h2><span>Green marks an all-correct round</span></div>${valid.length ? trialChart(valid) : '<p class="caption">No answered rounds available.</p>'}<div class="table-wrap"><table><thead><tr><th>Attempt</th><th>Speed</th><th>Hits</th><th>Outcome</th><th>Trajectory</th></tr></thead><tbody>${trials.map(trialRow).join('')}</tbody></table></div></section>
    <aside><section class="panel"><div class="panel-title"><h2>Session notes</h2></div><textarea id="session-note" class="note-input" maxlength="500" placeholder="Record your focus, surroundings or fatigue.">${escape(result.note || '')}</textarea><button class="button secondary wide section-gap" id="save-note">Save note</button></section>
    <section class="panel section-gap"><div class="panel-title"><h2>Setup and scoring</h2></div><p class="caption">${result.settings ? `${measurement(result.settings.targets)} targets · ${measurement(result.settings.trackingSeconds)} s tracking · starting speed ${fixed(result.settings.speed)}` : 'Training settings unavailable for this earlier record'}</p><p class="caption">${geometry ? `Viewport ${measurement(geometry.width)} × ${measurement(geometry.height)} px` : 'Display dimensions unavailable for this earlier record'}<br>${result.calibration ? `Calibrated display · reported viewing distance ${measurement(result.calibration.viewingDistanceCm)} cm` : 'Display calibration unavailable'}</p><p class="caption">${assessment ? `Reversals ${measurement(summary.reversalCount)} · boundary hits ${measurement(summary.boundaryHits)}. The estimate uses the geometric mean of the final six reversal speeds when the round, boundary and quality rules are met.` : 'The practice index is the geometric mean of the speeds in the latter half of valid rounds. Interrupted rounds are excluded.'}</p><p class="caption">Protocol ${escape(result.protocolVersion || 'Legacy v1')}<br>Scoring ${escape(result.scoringVersion || 'Legacy practice index')}</p></section><button class="button ghost wide section-gap" data-action="dashboard">Back to overview</button></aside></div></section>`;
  document.querySelector('#save-note').addEventListener('click', async () => {
    const original = { note: result.note ?? '' };
    const note = document.querySelector('#session-note').value.trim();
    try {
      await persist(next => {
        const existing = next.sessions.find(item => item.id === result.id);
        if (!existing) throw new Error('Save this session before adding a note.');
        existing.note = mergeEditedFields({ note: existing.note ?? '' }, original, { note }).note;
      });
      result.note = data.sessions.find(item => item.id === result.id).note;
      toast('Note saved');
    }
    catch (error) { toast(error.message); }
  });
  document.querySelector('#retry-save')?.addEventListener('click', async () => {
    try {
      await saveRecord(result);
      result.persisted = true;
      unsavedRecords.delete(result.id);
      if (route === 'result' && savedResult === result) renderResult();
      toast('Result saved');
    } catch (error) { toast(error.message); }
  });
  document.querySelector('#download-unsaved')?.addEventListener('click', () => downloadFile(JSON.stringify(result, null, 2), 'focus-lab-unsaved-' + result.id + '.json', 'application/json'));
  document.querySelectorAll('[data-replay]').forEach(button => button.addEventListener('click', () => { replay?.close(); replay = openReplay(trials[Number(button.dataset.replay)], { toast }); }));
  bindChart(main);
  revealResult();
}
function trialChart(trials) {
  const high = trials.reduce((maximum, trial) => Number.isFinite(trial.speed) ? Math.max(maximum, trial.speed) : maximum, 1);
  return `<div class="trial-bars">${trials.map((item, index) => {
    const tip = `Valid round ${index + 1} · speed ${fixed(item.speed)} · ${item.correct ? 'all correct' : 'missed'}`;
    const height = Number.isFinite(item.speed) ? Math.max(4, item.speed / high * 85) : 0;
    return `<div class="chart-point" tabindex="0" role="button" data-tip="${escape(tip)}"><div style="height:${height}px;background:${item.correct ? '#8bcbb0' : '#9a7a9f'}"></div><span>${index + 1}</span></div>`;
  }).join('')}</div><p class="chart-readout" aria-live="polite"></p>`;
}
function trialRow(trial, index) {
  if (!trial || typeof trial !== 'object' || Array.isArray(trial)) {
    return `<tr><td>${index + 1}</td><td colspan="4">Round details unavailable</td></tr>`;
  }
  const answered = trialStatus(trial) === 'valid';
  const reason = typeof trial.invalidReason === 'string' && trial.invalidReason
    ? trial.invalidReason : typeof trial.status === 'string' ? trial.status : '';
  const reasonText = Object.hasOwn(REASONS, reason) ? REASONS[reason] : reason || 'No valid response';
  const outcome = answered ? (trial.correct ? 'All correct' : 'Missed targets')
    : `<span class="status-pill partial">Excluded / unanswered</span><div class="caption">${escape(reasonText)}</div>`;
  const hits = answered ? `${measurement(trial.hits)} / ${measurement(trial.targetCount)}` : '—';
  const trajectory = Number.isSafeInteger(trial.seed ?? trial.motionSeed)
    ? `<button class="text-link" data-replay="${index}">Replay</button>` : '<span class="caption">No seed recorded</span>';
  return `<tr><td>${index + 1}</td><td>${fixed(trial.speed)}</td><td>${hits}</td><td>${outcome}</td><td>${trajectory}</td></tr>`;
}
function renderPlan() {
  const plan=getPlan(data);
  const today = dateKey(new Date());
  const nextDay = plan.days.find(day => day.planned && day.date >= today && day.completed < 2);
  const dayLabel = nextDay?.label || '';
  const nextLine = `${t('weekDone')} ${plan.completed} / ${plan.goal}. ${nextDay ? `${t('nextSession')}: ${dayLabel} ${nextDay.date.slice(5)}` : 'This week’s planned days are done, or the plan window has passed.'}`;
  main.innerHTML=heading('Your 90-day plan','Schedule two standard sessions on each of three days per week, following the Everyday Focus playbook.','<span class="subtle-label">Day '+plan.day+' of 90</span>')+`
    <p class="plan-next">${escape(nextLine)}</p><div class="section-gap"><button class="button" data-action="train">Start the next standard practice</button></div>
    <section class="panel"><div class="panel-title"><h2>My schedule</h2><span>Suggested days: Monday, Wednesday and Friday</span></div><div class="settings-panel" style="display:grid;grid-template-columns:1fr 1fr auto;gap:20px;align-items:end"><div class="setting-field"><label for="plan-start">Start date</label><input id="plan-start" type="date" value="${escape(data.plan.startDate)}"></div><div class="setting-field"><label for="weekly-goal">Standard sessions per week</label><select id="weekly-goal">${[2,3,4,6,8,10].map(value=>`<option value="${value}" ${value===data.plan.weeklyGoal?'selected':''}>${value} sessions</option>`).join('')}</select></div><button class="button" id="save-plan" style="margin-bottom:16px">Save plan</button></div></section>
    <div class="plan-phases">${[{title:'Build a foundation',days:'Days 1–30',body:'Practice identifying and tracking targets while seated. Keep the screen and viewing distance consistent.'},{title:'Steady tracking',days:'Days 31–60',body:'Continue seated practice. Standing on both feet is an optional task when comfortable.'},{title:'Keep a steady pace',days:'Days 61–90',body:'Choose a sustainable pace. The playbook’s optional balance tasks are intended for use with appropriate guidance.'}].map((item,index)=>`<section class="phase-card ${index===plan.phase.index-1?'active':''}"><span>${item.days}</span><h3>${item.title}</h3><p>${item.body}</p></section>`).join('')}</div>
    <div class="panel-title"><h2>13-week progress</h2><span>Completed standard sessions count automatically</span></div><div class="week-grid">${plan.weeks.map(week=>`<div class="plan-week ${week.index===plan.week?'current':''}"><h3>Week ${week.index}</h3><p>${week.start.slice(5)} to ${week.end.slice(5)}</p><strong>${week.completed}<small style="font-size:12px;color:var(--muted)"> / ${data.plan.weeklyGoal} sessions</small></strong></div>`).join('')}</div><div class="notice">Review comparable results and session notes on days 30, 60 and 90. Adjust the schedule as needed. Seated practice is the default throughout.</div>`;
  const original = { ...data.plan };
  document.querySelector('#save-plan').addEventListener('click', async () => {
    try {
      const start = document.querySelector('#plan-start').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || dateKey(new Date(start + 'T12:00:00')) !== start) throw new Error('Choose a valid start date.');
      const edited = { startDate: start, weeklyGoal: Number(document.querySelector('#weekly-goal').value) };
      await persist(next => { next.plan = mergeEditedFields(next.plan, original, edited); });
      if (route === 'plan') renderPlan();
      toast('Plan saved');
    } catch (error) { toast(error.message); }
  });
}
function renderGuide() {
  main.innerHTML = heading('Training guide', 'How to practice, calibrate your display and interpret your results.') + `<div class="guide-content"><div>${steps()}
    <section class="panel section-gap scoring-basis" id="scoring-basis"><h2>How scoring works</h2>
      <p>Focus Lab estimates tracking speed on its own relative scale. Its results are independent of official NeuroTracker or NeuroTrackerX scores and cannot be converted to them. The controlled session uses a 1-up/1-down adaptive staircase: speed increases after an all-correct valid round and decreases otherwise (Levitt, 1971). When the protocol’s round, reversal and boundary criteria are met, the estimate is the geometric mean of the final six reversal speeds. The tracking task draws on published 3D multiple-object tracking studies (Faubert, 2013; Plourde, Corbeil &amp; Faubert, 2017). Focus Lab defines its own trial count, step sizes, starting speed, stopping rules and estimator. Human reliability, validity and norms have yet to be established for this implementation. The result cannot be used as a medical diagnosis.</p>
      <h3>Practice speed index</h3>
      <p>Practice speeds up after an all-correct valid round and slows down otherwise. The multiplier is 1.15 for rounds 1–5, 1.10 for rounds 6–10 and 1.05 thereafter, within a speed range of 0.1–4.0. The index is the geometric mean of the speeds in the latter half of valid rounds. It does not use staircase reversals or the final six reversal speeds.</p>
      <h3>Controlled session estimate</h3>
      <p>The controlled session uses the geometric mean of the final six reversal speeds only when all round, reversal and boundary criteria are met. If the criteria are not met, the estimate stays empty. The practice speed index is calculated separately.</p>
      <h3>References</h3>
      <ol class="scoring-refs">
        <li>Levitt, H. (1971). Transformed up-down methods in psychoacoustics. The Journal of the Acoustical Society of America, 49(2B), 467–477. <a href="https://doi.org/10.1121/1.1912375" target="_blank" rel="noreferrer">https://doi.org/10.1121/1.1912375</a></li>
        <li>Faubert, J. (2013). Professional athletes have extraordinary skills for rapidly learning complex and neutral dynamic visual scenes. Scientific Reports, 3, 1154. <a href="https://doi.org/10.1038/srep01154" target="_blank" rel="noreferrer">https://doi.org/10.1038/srep01154</a></li>
        <li>Plourde, M., Corbeil, M.-E., &amp; Faubert, J. (2017). Effect of age and stereopsis on a multiple-object tracking task. PLoS ONE, 12(12), e0188373. <a href="https://doi.org/10.1371/journal.pone.0188373" target="_blank" rel="noreferrer">https://doi.org/10.1371/journal.pone.0188373</a></li>
      </ol>
      <p>These papers describe the staircase method and the published tracking task. Their results do not establish an equivalence between Focus Lab speeds and published or commercial scores.</p>
    </section>
    <section class="panel section-gap"><h2>Practice and controlled sessions</h2><p>In practice, choose 2–4 targets, 5 or 20 rounds, and a tracking duration. Completing 20 valid rounds counts toward your 90-day plan. A controlled session fixes eight spheres, four targets, two seconds to identify, eight seconds to track and a starting speed of 0.8. Calibrate your display and confirm your viewing distance first.</p><p>The experimental protocol requires at least 30 valid rounds and eight reversals, with a maximum of 60 valid rounds. The threshold stays empty if there are too few rounds or reversals, or more than three boundary hits.</p></section>
    <section class="panel section-gap"><h2>Interruptions and frame quality</h2><p>Browser frame updates drive each round. A pause, background tab, loss of focus or long frame excludes the current unanswered round. Resume to generate a fresh round at the same speed. Each attempt and its reason are recorded. If the window size, full-screen mode or zoom changes during a controlled session, end the session and start again.</p><p>The current quality limits are a maximum frame interval of 250 ms, a minimum average tracking rate of 24 fps and a maximum phase overrun of 100 ms. These engineering limits and supported devices need further validation. Browser timestamps estimate presentation time and do not measure physical light output.</p></section>
    <section class="panel section-gap"><h2>Display calibration and comparisons</h2><p>Match the outline to a standard card edge or a ruler and enter the distance from your eyes to the screen. Keep your posture, viewing distance, screen and browser zoom consistent. The on-screen room uses perspective on a single display.</p><p>Trend lines connect sessions with matching mode, starting speed, protocol, scoring version, motion model, viewport and calibration. Earlier records keep their original scores and are compared separately. Missing timing or trajectory data remain unavailable.</p></section>
    <section class="panel section-gap"><h2>How speed adapts</h2><p>Practice adjusts speed by factors of 1.15, 1.10 and 1.05 across the three round ranges. A controlled session makes symmetric changes on a logarithmic scale and reduces the step size as reversals accumulate. Both modes use the app’s relative speed range of 0.1–4.0.</p><p>Selecting all four targets from eight by chance has a probability of 1/70. The percentage of all-correct rounds and the proportion of individual targets found are different measures. Scores describe performance on this task.</p></section>
    <section class="panel section-gap source-links"><h2>Methods and open source</h2><p>The scene uses <a href="https://github.com/mrdoob/three.js/tree/r182" target="_blank" rel="noreferrer">Three.js r182</a> under the <a href="./vendor/THREE-LICENSE.txt" target="_blank">MIT License</a>. The training flow draws on <a href="https://github.com/flowersteam/cognitive-testbattery" target="_blank" rel="noreferrer">cognitive-testbattery</a>.</p><p>The measurement design draws on <a href="https://psychopy.org/api/data.html#psychopy.data.StairHandler" target="_blank" rel="noreferrer">PsychoPy staircases</a>, <a href="https://www.jspsych.org/v8/plugins/virtual-chinrest/" target="_blank" rel="noreferrer">jsPsych display calibration</a> and <a href="https://www.jspsych.org/v8/overview/timing-accuracy/" target="_blank" rel="noreferrer">browser timing guidance</a>. Focus Lab implements its own trial counts, step sizes and quality limits.</p><p>Export fields reference the <a href="https://bids-specification.readthedocs.io/en/stable/modality-specific-files/behavioral-experiments.html" target="_blank" rel="noreferrer">BIDS behavioral data specification</a>. Focus Lab exports trial and event TSV files and a JSON dictionary. For research on transfer beyond the tracking task, see this <a href="https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2020.00196/full" target="_blank" rel="noreferrer">randomized study of 84 participants</a>.</p></section>
    <section class="panel section-gap"><h2>Plans, replays and records</h2><p>The 90-day plan follows the Everyday Focus playbook: two standard sessions on Monday, Wednesday and Friday. Review matching scores and notes on days 30, 60 and 90. Standing and balance tasks are optional. Seated practice is the default.</p><p>New records store trajectory seeds, validity, frame statistics, phase events and responses. Replays let you inspect saved trajectories. Each browser stores its own records. From History, download a JSON backup, trial and event tables, and a data dictionary.</p></section></div></div>`;
}
function downloadFile(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportData() {
  try {
    // A finished session is already available for download while queued to save.
    if (writer.pending && !unsavedRecords.size) await writer.idle();
    let stored;
    let backup;
    let message = 'Backup exported';
    try {
      stored = localStorage.getItem(STORAGE_KEY);
      backup = loadData({ getItem: () => stored });
    } catch (error) {
      if (typeof stored === 'string' && !unsavedRecords.size) {
        downloadFile(stored, 'focus-lab-original-' + dateKey() + '.txt', 'text/plain;charset=utf-8');
        toast('Original browser data exported for recovery.');
        return;
      }
      if (storageError && !unsavedRecords.size) throw error;
      backup = { ...data, sessions: [...data.sessions] };
      if (typeof stored === 'string') backup.originalStorageText = stored;
      message = typeof stored === 'string' ? 'Recovery backup includes the original browser data' : 'In-memory backup exported. Browser storage is unavailable';
    }
    for (const record of unsavedRecords.values()) {
      const index = backup.sessions.findIndex(item => item.id === record.id);
      if (index < 0) backup.sessions.push(record); else backup.sessions[index] = record;
    }
    downloadFile(JSON.stringify(backup, null, 2), 'focus-lab-' + dateKey() + '.json', 'application/json');
    toast(message + (unsavedRecords.size ? '. Includes sessions awaiting local storage.' : '.'));
  }
  catch (error) { toast('Export failed. ' + error.message); }
}
async function downloadResearch(kind) {
  try {
    if (writer.pending) await writer.idle();
    const records = freshData().sessions;
    const content = kind === 'trials' ? exportTrialTSV(records) : kind === 'events' ? exportEventTSV(records) : exportDataDictionary();
    downloadFile(typeof content === 'string' ? content : JSON.stringify(content, null, 2), 'focus-lab-' + dateKey() + '-' + kind + (kind === 'dictionary' ? '.json' : '.tsv'), kind === 'dictionary' ? 'application/json' : 'text/tab-separated-values;charset=utf-8');
    toast('Analysis files exported');
  } catch (error) { toast('Export failed. ' + error.message); }
}
function setShell(showApp) {
  document.body.classList.toggle('is-landing', !showApp);
  const shell = document.querySelector('.app-shell');
  const landing = document.querySelector('#landing');
  if (shell) shell.hidden = !showApp;
  if (landing) landing.hidden = showApp;
}
function stopPageMotion() {
  pageMotion?.stop?.();
  pageMotion = null;
  main.style.removeProperty('transform');
  main.style.removeProperty('opacity');
}
function updateMobileAction(next) {
  primaryObserver?.disconnect();
  primaryObserver = null;
  const dock = document.querySelector('#mobile-primary');
  dock.hidden = !['home', 'dashboard', 'plan', 'guide'].includes(next);
  if (dock.hidden) return;
  const scope = next === 'home' ? document.querySelector('.landing-hero') : main;
  const inline = scope?.querySelector('[data-action="train"]');
  if (!inline) return;
  if (!('IntersectionObserver' in window)) { dock.hidden = true; return; }
  primaryObserver = new IntersectionObserver(([entry]) => { dock.hidden = entry.isIntersecting; }, { threshold: 0 });
  primaryObserver.observe(inline);
}
async function enterPage(element) {
  stopPageMotion();
  const expectedRoute = route;
  if (!element || reducedMotion() || document.body.classList.contains('is-tracking')) return;
  try {
    const motion = await loadMotion();
    if (!element.isConnected || route !== expectedRoute || document.body.classList.contains('is-tracking')) return;
    pageMotion = motion.animate(element, { opacity: [0, 1] }, { duration: 0.2, ease: [0.16, 1, 0.3, 1] });
  } catch { /* the page still works without the motion file */ }
}
function revealResult() {
  if (reducedMotion()) return;
  loadMotion().then(motion => {
    document.querySelectorAll('#result-now .results-metrics strong').forEach((element, index) => {
      motion.animate(element, { opacity: [0, 1], transform: ['translateY(6px)', 'translateY(0px)'] }, { duration: 0.22, delay: index * 0.04 });
    });
  }).catch(() => {});
}
let motionPromise;
function loadMotion() {
  if (window.Motion?.animate) return Promise.resolve(window.Motion);
  motionPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/motion.js';
    script.onload = () => window.Motion?.animate ? resolve(window.Motion) : reject(new Error('motion'));
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return motionPromise;
}
function navigate(next) {
  if (!next) next = 'home';
  else if (!Object.hasOwn(routeKeys, next)) next = 'dashboard';
  if (finalSavePending) {
    if (next !== route) leavingFor = next;
    history.replaceState(null, '', '#' + route);
    return;
  }
  if (trainingView?.active && next !== route) { history.replaceState(null, '', '#' + route); askLeave(next); return; }
  stopPageMotion();
  destroyTour();
  homeFilm.stop();
  replay?.close(); replay = null;
  if (trainingView) { trainingView.destroy(); trainingView = null; }
  document.body.classList.remove('is-tracking');
  route = next;
  document.body.dataset.page = next;
  history.replaceState(null, '', '#' + next);
  document.querySelector('#breadcrumb').textContent = t(routeKeys[next]);
  document.querySelectorAll('a[data-page], button[data-page]').forEach(link => {
    link.classList.toggle('active', link.dataset.page === next);
    if (link.dataset.page === next) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  setShell(next !== 'home');
  if (next === 'home') { window.scrollTo(0, 0); updateMobileAction(next); homeFilm.start(); return; }
  try { if (!storageError) data = loadData(); } catch (error) { storageError = error.message; }
  ({ dashboard: renderDashboard, training: renderTraining, history: renderHistory, plan: renderPlan, guide: renderGuide, result: renderResult })[next]();
  window.scrollTo(0, 0);
  updateMobileAction(next);
  main.focus({ preventScroll: true });
  if (next !== 'training') enterPage(main);
}
document.addEventListener('click', event => {
  if (event.target.closest('#open-tour')) {
    event.preventDefault();
    try { sessionStorage.setItem('focus-lab.tour-now', '1'); } catch { /* the training page can still open the guide */ }
    navigate('training');
    return;
  }
  const scroll = event.target.closest('[data-scroll]');
  if (scroll) {
    event.preventDefault();
    document.getElementById(scroll.dataset.scroll)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  const nav = event.target.closest('a[data-page], button[data-page]');
  if (nav) { event.preventDefault(); if (nav.dataset.page !== route) navigate(nav.dataset.page); return; }
  const action = event.target.closest('[data-action]');
  if (action) {
    const name = action.dataset.action;
    if (name === 'export') exportData();
    else if (name === 'export-trials') downloadResearch('trials');
    else if (name === 'export-events') downloadResearch('events');
    else if (name === 'export-dictionary') downloadResearch('dictionary');
    else if (['train', 'quick', 'assess'].includes(name)) {
      if (!finalSavePending && !trainingView?.active) {
        navigate('training');
        trainingView.$('#training-mode').value = name === 'assess' ? 'assessment' : 'practice';
        trainingView.modeChanged();
        if (name === 'quick') { trainingView.$('#trials').value = '5'; trainingView.updateIdle(); }
      }
    } else navigate(name);
    return;
  }
  const result = event.target.closest('[data-result]');
  if (result) { savedResult = data.sessions.find(item => item.id === result.dataset.result); navigate('result'); }
});
document.querySelector('#export-button').addEventListener('click', exportData);
document.querySelector('#help-button').addEventListener('click', () => navigate('guide'));
document.querySelector('#cancel-leave').addEventListener('click', () => { document.querySelector('#confirm-dialog').close(); leavingFor = null; trainingView?.resume(); restoreFocus(); });
document.querySelector('#confirm-leave').addEventListener('click', stopSessionAndLeave);
document.querySelector('#confirm-dialog').addEventListener('cancel', () => { leavingFor = null; trainingView?.resume(); restoreFocus(); });
window.addEventListener('beforeunload', event => { if (trainingView?.active || writer.pending || unsavedRecords.size) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('hashchange', () => { const next = location.hash.slice(1) || 'home'; if (next !== route) navigate(next); });
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  // Form drafts and a live training view belong to this tab. Read-only views
  // may refresh immediately and all other routes reload data on entry.
  if (route === 'dashboard' || route === 'history') navigate(route);
});
document.addEventListener('keydown', event => trainingView?.keydown(event));
document.querySelector('#date-label').textContent = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', weekday: 'long' });
applyStatic();
navigate(location.hash.slice(1) || 'home');
