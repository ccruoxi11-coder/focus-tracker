import { loadData, saveData, defaultData, getPlan, getStats, dateKey, sessionSummary } from './model.js?v=2.0.0';
import { TrainingView } from './training-ui.js?v=2.2.0';
import { openReplay } from './replay.js?v=2.0.4';
import { exportTrialTSV, exportEventTSV, exportDataDictionary } from './protocol.js?v=2.0.0';
import { t, getLocale, setLocale, applyStatic } from './i18n.js?v=2';
import { destroyTour } from './tour.js?v=2';
import { clip, displayFixed, displayNumber, escapeHtml, normalizeRoute, safeFilename } from './safe.js?v=1';

const main = document.querySelector('#main-content');
const labels = { home: '产品介绍', dashboard: '训练总览', training: '追踪训练', history: '成绩记录', plan: '90 天计划', guide: '训练指南', result: '本次成绩' };
const playIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.5v13l10-6.5z"/></svg>';
let data;
let storageError = '';
try { data = loadData(); } catch (error) { data = defaultData(); storageError = error.message; }
let route = '';
let trainingView = null;
let savedResult = null;
let replay = null;
const unsavedRecords = new Map();
let leavingFor = null;
let toastTimer;
let pageMotion = null;
let returnFocus = null;
const routeKeys = { home: 'routeHome', dashboard: 'routeDashboard', training: 'routeTraining', history: 'routeHistory', plan: 'routePlan', guide: 'routeGuide', result: 'routeResult' };
function L(zhText, enText) { return getLocale() === 'en' ? enText : zhText; }
function reducedMotion() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

function escape(value) { return escapeHtml(clip(value, 500)); }
function fixed(value) { return displayFixed(value); }
function count(value) { return displayNumber(value); }
function formatDate(value) { return new Date(value).toLocaleString(getLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); }
function notice(message) { return message ? `<div class="notice error" role="alert">${escape(message)}</div>` : ''; }
function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3500);
}
function persist(next) {
  if (storageError) throw new Error('已有记录读取失败，请先导出或检查浏览器存储后重试。');
  saveData(next);
  data = next;
}
function freshData() {
  if (storageError) throw new Error(storageError);
  return loadData();
}
function heading(title, description, right = '') {
  return `<div class="page-heading"><div><div class="eyebrow">YOUR DAILY FOCUS</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${right}</div>`;
}
function sharedOrigin() {
  const host = location.hostname;
  return host === 'github.io' || host.endsWith('.github.io');
}
function sharedOriginNotice() {
  if (!sharedOrigin()) return '';
  return notice(L(
    '这个 github.io 地址和同一 GitHub 账号下的其他页面共用浏览器存储。那些页面可以读取或改写这里的练习记录。请在成绩记录里导出备份；需要分开保存时，再把站点放到独立域名。',
    'This github.io address shares browser storage with other pages on the same GitHub account. Those pages can read or change these records. Export a backup from Records, or use a separate domain when the records should stay apart.'
  ));
}
function showSharedOrigin() {
  const note = document.querySelector('#origin-note');
  if (!note || !sharedOrigin()) return;
  note.hidden = false;
  note.textContent = L(
    '这个 github.io 地址和同一账号的其他页面共用浏览器存储。其他页面可以读取或改写练习记录，请定期导出备份。',
    'This github.io address shares browser storage with other pages on the same account. Export a backup, because those pages can read or change the records.'
  );
}
function closeLandingMenu() {
  const nav = document.querySelector('#landing-nav');
  const menu = document.querySelector('#landing-menu');
  nav?.classList.remove('is-open');
  menu?.setAttribute('aria-expanded', 'false');
}
function focusPage(next) {
  const skip = document.querySelector('.skip-link');
  if (skip) skip.setAttribute('href', next === 'home' ? '#landing-top' : '#main-content');
  const target = next === 'home' ? document.querySelector('#landing-top') : main;
  if (target && !document.querySelector('dialog[open]')) target.focus({ preventScroll: true });
}
function ballArtwork() {
  const balls = [[15,23,39],[49,9,43],[77,34,31],[27,61,32],[65,70,44],[11,78,24],[49,43,27],[81,83,26]];
  return `<div class="hero-balls" aria-hidden="true"><div class="hero-box"></div>${balls.map(([left,top,size]) => `<i class="hero-ball" style="left:${left}%;top:${top}%;width:${size}px;height:${size}px"></i>`).join('')}<span class="hero-cross">+</span></div>`;
}
function chart(sessions, id = '') {
  if (!sessions.length) return `<div class="chart-empty"><strong>${L('你的第一条成长曲线，从这里开始', 'Your first curve starts here')}</strong><p>${L('完成练习或测评后，在相同条件下查看速度变化', 'After a saved session, matching conditions appear here.')}</p></div>`;
  const values = sessions.slice(-12).map(item => ({ ...item, score: item.score ?? item.summary?.score ?? null }));
  const scored = values.map(item => item.score).filter(Number.isFinite);
  const high = Math.max(1, ...(scored.length ? scored : [1])) * 1.15;
  const width = 680, height = 150, pad = 24;
  const points = values.map((item, index) => [values.length === 1 ? width / 2 : pad + index * (width - pad * 2) / (values.length - 1), Number.isFinite(item.score) ? height - item.score / high * (height - 25) : height - 8]);
  const line = points.map(point => point.join(',')).join(' ');
  const marks = points.map(([x, y], index) => {
    const item = values[index];
    const tip = `${formatDate(item.finishedAt)} · ${modeLabel(item)} · ${Number.isFinite(item.score) ? fixed(item.score) : L('空', 'Empty')}`;
    return `<g class="chart-point" tabindex="0" role="button" data-tip="${escape(tip)}" transform="translate(${x} ${y})"><circle r="12" fill="transparent"/><circle r="4" fill="#2f7590"/><text y="-14" text-anchor="middle" fill="#1c3144" font-size="10">${Number.isFinite(item.score) ? fixed(item.score) : '·'}</text></g>`;
  }).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${width} 178" role="img" aria-label="${L('最近可比较成绩', 'Recent comparable scores')}">${[30, 70, 110, 150].map(y => `<line x1="12" y1="${y}" x2="668" y2="${y}" stroke="#1c314414"/>`).join('')}<defs><linearGradient id="area${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3d8ea4" stop-opacity=".22"/><stop offset="1" stop-color="#3d8ea4" stop-opacity="0"/></linearGradient></defs><polygon points="${points[0][0]},155 ${line} ${points.at(-1)[0]},155" fill="url(#area${id})"/><polyline points="${line}" fill="none" stroke="#2f7590" stroke-width="2.5"/>${marks}</svg><p class="chart-readout" aria-live="polite"></p><div class="chart-labels"><span>${formatDate(values[0].finishedAt)}</span><span>${L('相同协议、起始速度与显示条件', 'Same protocol, start speed, and display')}</span><span>${formatDate(values.at(-1).finishedAt)}</span></div>`;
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
  return `<div class="guide-strip"><div class="guide-step"><span class="step-num">1</span><div><strong>识别目标</strong><p>记住高亮的目标球。</p></div></div><div class="guide-step"><span class="step-num">2</span><div><strong>持续追踪</strong><p>颜色消失后，跟随目标移动。</p></div></div><div class="guide-step"><span class="step-num">3</span><div><strong>回忆并选择</strong><p>运动停止后，选出最初的目标。</p></div></div></div>`;
}
function renderDashboard() {
  const baseStats = getStats(data);
  const stats = getStats(data, baseStats.latestGroup || undefined);
  const measured = stats.latestGroup?.mode === 'assessment';
  const plan = getPlan(data);
  main.innerHTML = heading('每一次专注，都算数。', '给注意力留一点时间，让追踪变得更从容。', '<button class="button secondary small" data-action="assess">受控测评</button>') + notice(storageError) + sharedOriginNotice() + `
    <div class="dashboard-layout"><div>
      <section class="hero-card"><div class="hero-copy"><span class="tag">MULTIPLE OBJECT TRACKING</span><h2>在动态中，<br>找到你的专注。</h2><p>记住目标，跟随移动，再找出它们。<br>让每一轮难度随你的表现调整。</p><button class="button" data-action="train">${playIcon} 开始今日训练</button></div>${ballArtwork()}</section>
      <div class="metrics-row"><div class="metric-card"><div class="metric-label">${measured ? '最近可比测评' : '最近可比练习'}</div><div class="metric-value">${fixed(stats.lastScore)}<small>${measured ? '实验阈值' : '速度指数'}</small></div><div class="metric-foot">同条件、同版本分别比较</div></div><div class="metric-card"><div class="metric-label">累计完成</div><div class="metric-value">${stats.totalSessions}<small>次训练</small></div><div class="metric-foot">日常练习与受控测评分开记录</div></div><div class="metric-card"><div class="metric-label">累计专注时间</div><div class="metric-value">${Math.round(stats.minutes)}<small>分钟</small></div><div class="metric-foot">来自已完成练习的实际用时</div></div></div>
      <section class="panel chart-panel"><div class="panel-title"><h2>看见你的进步</h2><button class="text-link" data-action="history">全部记录</button></div>${chart(stats.trend, 'dashboard')}</section>
    </div><div class="week-panel">
      <section class="panel"><div class="panel-title"><h2>本周训练</h2><span>每周目标</span></div><div class="week-count">${plan.completed}<small> / ${plan.goal} 次</small></div><p class="caption">完成标准训练，逐步建立节奏。</p><div class="meter"><i style="width:${Math.min(100, plan.completed / plan.goal * 100)}%"></i></div><div class="week-days">${plan.days.map(day => `<div class="week-day"><div class="day-circle ${day.planned ? 'planned' : ''} ${day.completed ? 'done' : ''} ${day.date === dateKey(new Date()) ? 'today' : ''}">${day.completed ? '✓' : day.date.slice(8)}</div>${day.label}</div>`).join('')}</div></section>
      <section class="panel"><div class="panel-title"><h2>90 天专注计划</h2><span>第 ${plan.day} 天</span></div><div class="plan-stage"><div class="stage-graphic">◎</div><div><strong>${escape(plan.phase.title)}</strong><p>第 ${plan.week} 周 / 共 13 周</p></div></div><p class="caption">从稳定坐姿开始。按自己的节奏，记录每一次练习与感受。</p><button class="button secondary wide" data-action="plan">查看我的计划</button></section>
      <div class="caption" style="padding:0 4px">第一次体验？先用 5 轮熟悉规则。<br><button class="text-link" data-action="quick">快速体验</button> <span>· 约 1–2 分钟</span></div>
    </div></div>${steps()}`;
  bindChart(main);
}
function saveRecord(record) {
  const next = freshData();
  const index = next.sessions.findIndex(item => item.id === record.id);
  if (index < 0) next.sessions.push(record); else next.sessions[index] = record;
  next.activeSession = ['complete','partial'].includes(record.status) ? null : { id: record.id };
  persist(next);
}
function renderTraining() {
  trainingView = new TrainingView({ container: main, data, heading, steps, toast,
    onSavePreferences: patch => { const next = freshData(); Object.assign(next, patch); persist(next); },
    onCheckpoint: saveRecord,
    onQuit: () => askLeave('dashboard'),
    onFinished: record => {
      savedResult = record;
      try { saveRecord(record); savedResult.persisted = true; unsavedRecords.delete(record.id); }
      catch (error) { savedResult.persisted = false; savedResult.saveError = error.message; unsavedRecords.set(record.id, savedResult); }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      const destination = leavingFor || 'result';
      leavingFor = null;
      document.querySelector('#confirm-dialog').close();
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
  return sessionSummary(record) || { score: null, accuracy: 0, hitRate: 0, totalTrials: 0, correctTrials: 0, invalidTrials: 0 };
}
function completeRecord(record) { return record.completed !== false && !['running','paused','partial','active','pending'].includes(record.status); }
function modeLabel(record) { return record.mode === 'assessment' ? L('受控测评', 'Controlled session') : record.mode === 'practice' ? record.settings?.trials === 5 ? L('快速体验', '5-round trial') : L('日常练习', 'Practice') : L('旧版练习', 'Earlier record'); }
function renderHistory(filter = 'all') {
  const sessions = [...data.sessions].reverse().filter(item => filter === 'all' || (filter === 'legacy' ? !item.mode : item.mode === filter));
  main.innerHTML = heading('留下练习的轨迹。', '分开查看练习、测评和旧版记录。', '<button class="button secondary small" data-action="export">备份 JSON</button>') + notice(storageError) + sharedOriginNotice() + `
    <div class="export-row"><div class="setting-field"><label for="history-mode">${L('记录类型', 'Record type')}</label><select id="history-mode"><option value="all">${L('所有记录', 'All records')}</option><option value="practice">${L('日常练习', 'Practice')}</option><option value="assessment">${L('受控测评', 'Controlled session')}</option><option value="legacy">${L('旧版记录', 'Earlier records')}</option></select><p class="caption">${L('筛选只改变列表，不改已保存的记录。', 'Filtering changes the list only. Saved records stay as they are.')}</p></div><div class="export-actions"><button class="button ghost small" data-action="export-trials">导出逐轮表</button><button class="button ghost small" data-action="export-events">导出事件表</button><button class="button ghost small" data-action="export-dictionary">字段说明</button></div></div>
    <section class="panel"><div class="panel-title"><h2>本机记录</h2><span>${count(sessions.length)} 条</span></div>${sessions.length ? `<div class="table-wrap"><table><thead><tr><th>时间</th><th>类型 / 状态</th><th>有效 / 排除轮</th><th>速度结果</th><th>全对率</th><th>操作</th></tr></thead><tbody>${sessions.map(item => { const summary = summaryFor(item); const complete = completeRecord(item); return `<tr><td>${formatDate(item.finishedAt || item.updatedAt || item.startedAt)}</td><td><span class="status-pill ${complete ? item.mode === 'assessment' ? 'quick' : '' : 'partial'}">${modeLabel(item)}</span><div class="caption">${complete ? item.quality?.comparable === false ? '条件变化 · 不入趋势' : '已完成' : '未完成'}</div></td><td>${count(summary.totalTrials)} / ${count(summary.invalidTrials || 0)}</td><td>${complete ? fixed(summary.score) : '—'}<div class="caption">${item.mode === 'assessment' ? summary.stable && complete ? '实验阈值估计' : '估计条件不足' : '练习速度指数'}</div></td><td>${count(summary.accuracy)}%</td><td><button class="text-link" data-result="${escape(item.id)}">查看详情</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty-table">还没有这类记录。<div class="section-gap"><button class="button" data-action="train">开始练习</button></div></div>'}</section><div class="notice">旧版分数保留原值。新趋势按训练方式、起始速度、协议、评分版本和显示条件分组。逐轮表保留无效尝试，便于核对。</div>`;
  document.querySelector('#history-mode').value = filter;
  document.querySelector('#history-mode').addEventListener('change', event => renderHistory(event.target.value));
}
function renderResult() {
  const result = savedResult;
  if (!result) { navigate('history'); return; }
  const summary = summaryFor(result);
  const complete = completeRecord(result);
  const assessment = result.mode === 'assessment';
  const trials = Array.isArray(result.trials) ? result.trials : [];
  const settings = result.settings && typeof result.settings === 'object' ? result.settings : {};
  const valid = trials.filter(trial => trial && trial.valid !== false && typeof trial.correct === 'boolean');
  const scoreReady = complete && Number.isFinite(summary.score);
  const status = !complete ? L('本次记录尚未完成。', 'This record is not finished.') : assessment ? summary.stable && result.quality?.comparable !== false ? L('本次达到实验协议的估计条件。', 'This session met the estimate rules.') : L('本次估计条件不足。', 'The estimate conditions were not met.') : L('完成了一次专注练习。', 'Practice session complete.');
  const detail = assessment ? L('阈值来自本版本候选协议，可靠性仍需独立验证。', 'The threshold uses this version’s candidate rules and still needs separate validation.') : L('速度指数来自实际有效轮次。', 'The speed index comes from the valid rounds.');
  const geometry = result.environment?.geometry;
  const saved = result.persisted === false ? false : result.persisted === true || data.sessions.some(item => item.id === result.id);
  const same = result.comparisonKey && result.quality?.comparable !== false ? getStats(data, { comparisonKey: result.comparisonKey }).trend : [];
  const compare = result.quality?.comparable === false || !result.comparisonKey
    ? L('条件或版本不一致，本次不和历史比较。', 'Conditions or versions differ, so this result is not compared.')
    : same.length < 2 ? t('notEnough') : L(`同条件已有 ${same.length} 次记录。`, `${same.length} matching records.`);
  const emptyReason = scoreReady ? '' : escape(summary.qualityReason || (!complete ? L('本次尚未完成，数值留空。', 'This session is unfinished, so the value stays empty.') : t('emptyEstimate')));
  const scoreLabel = assessment ? t('threshold') : t('practiceIndex');
  main.innerHTML = heading(status, detail, `<button class="button secondary small" data-action="${assessment ? 'assess' : 'train'}">${assessment ? L('再测一次', 'Run it again') : L('再练一次', 'Practice again')}</button>`) + `
    <section class="result-block" id="result-now"><h2>${t('resultNow')}</h2><section class="results-hero"><div><span class="tag">${assessment ? 'ASSESSMENT' : result.mode ? 'PRACTICE' : 'EARLIER'}</span><h2 style="margin-top:15px">${modeLabel(result)}</h2><p>${formatDate(result.finishedAt || result.updatedAt || result.startedAt)}</p></div><div class="results-metrics"><div><strong>${scoreReady ? fixed(summary.score) : L('空', 'Empty')}</strong><span>${scoreLabel}</span></div><div><strong>${count(summary.totalTrials)}</strong><span>${t('validRounds')}</span></div><div><strong>${count(summary.invalidTrials || 0)}</strong><span>${t('excludedRounds')}</span></div><div><strong>${count(summary.accuracy)}<small>%</small></strong><span>${t('accuracy')}</span></div></div></section><p class="caption">${saved ? t('savedOk') : t('savedNo')}</p></section>
    <section class="result-block" id="result-why"><h2>${t('resultWhy')}</h2>
    ${scoreReady ? '' : `<div class="notice">${emptyReason}</div>`}
    ${assessment && scoreReady ? `<div class="notice">${escape(summary.qualityReason || '')}${result.quality?.comparable === false ? L(' 显示条件发生变化，本次不进入可比趋势。', ' Display conditions changed, so this stays out of the trend.') : ''}</div>` : result.quality?.comparable === false ? `<div class="notice">${L('本次显示条件发生变化，练习结果保留，不进入可比趋势。', 'Display conditions changed. The practice result is kept and left out of the trend.')}</div>` : ''}
    <p class="caption">${compare}</p></section>
    <div id="result-save-state">${result.persisted === false ? notice(L('成绩尚未保存。', 'The result is not saved yet. ') + result.saveError) + `<div class="export-actions section-gap"><button class="button" id="retry-save">${L('重试保存成绩', 'Retry save')}</button><button class="button secondary" id="download-unsaved">${L('下载本次完整记录', 'Download this record')}</button></div>` : ''}</div>
    <section class="result-block" id="result-next"><h2>${t('resultNext')}</h2>
    <div class="dashboard-layout section-gap"><section class="panel"><div class="panel-title"><h2>有效轮的速度变化</h2><span>绿色为全部正确</span></div>${valid.length ? trialChart(valid) : '<p class="caption">暂无有效答题轮。</p>'}<div class="table-wrap"><table><thead><tr><th>尝试</th><th>速度</th><th>命中</th><th>结果</th><th>轨迹</th></tr></thead><tbody>${trials.map((trial, index) => { const answered = trial && trial.valid !== false && typeof trial.correct === 'boolean'; return `<tr><td>${index + 1}</td><td>${fixed(trial?.speed)}</td><td>${answered ? `${count(trial.hits)} / ${count(trial.targetCount)}` : '—'}</td><td>${answered ? trial.correct ? '全部正确' : '未全部找回' : `<span class="status-pill partial">已排除 / 未答</span><div class="caption">${escape(trial?.invalidReason || trial?.status || '无有效答案')}</div>`}</td><td>${Number.isInteger(trial?.seed ?? trial?.motionSeed) ? `<button class="text-link" data-replay="${index}">回放</button>` : '<span class="caption">未记录种子</span>'}</td></tr>`; }).join('')}</tbody></table></div></section>
    <aside><section class="panel"><div class="panel-title"><h2>这次练习的感受</h2></div><textarea id="session-note" class="note-input" maxlength="500" placeholder="记录专注程度、环境或疲劳感。">${escape(result.note || '')}</textarea><button class="button secondary wide section-gap" id="save-note">保存备注</button></section>
    <section class="panel section-gap"><div class="panel-title"><h2>条件与计分规则</h2></div><p class="caption">${count(settings.targets)} 目标 · ${count(settings.trackingSeconds)} 秒追踪 · 起始 ${fixed(settings.speed)}</p><p class="caption">${geometry && typeof geometry === 'object' ? `训练画面 ${count(geometry.width)} × ${count(geometry.height)} 像素` : '旧版未记录画面几何'}<br>${result.calibration && typeof result.calibration === 'object' ? `尺寸校准 · 手填视距 ${count(result.calibration.viewingDistanceCm)} 厘米` : '未记录显示校准'}</p><p class="caption">${assessment ? `有效反转 ${count(summary.reversalCount || 0)} 次 · 触边 ${count(summary.boundaryHits)} 次。取最后 6 次反转速度几何均值，轮数、边界或质量条件不足时留空。` : '后半程有效轮速度的几何平均值。中断轮不参与计分。'}</p><p class="caption">协议 ${escape(result.protocolVersion || '旧版 v1')}<br>计分 ${escape(result.scoringVersion || '旧版练习指数')}</p></section><button class="button ghost wide section-gap" data-action="dashboard">${L('返回训练总览', 'Back to overview')}</button></aside></div></section>`;
  document.querySelector('#save-note').addEventListener('click', () => {
    try { const next = freshData(); const existing = next.sessions.find(item => item.id === result.id); if (!existing) throw new Error('请先保存本次记录。'); existing.note = String(document.querySelector('#session-note').value || '').replace(/\0/g, '').trim().slice(0, 500); persist(next); result.note = existing.note; toast('备注已保存'); }
    catch (error) { toast(error.message); }
  });
  document.querySelector('#retry-save')?.addEventListener('click', () => { try { saveRecord(result); result.persisted = true; unsavedRecords.delete(result.id); renderResult(); toast('成绩已保存'); } catch (error) { toast(error.message); } });
  document.querySelector('#download-unsaved')?.addEventListener('click', () => downloadFile(JSON.stringify(result, null, 2), 'focus-lab-unsaved-' + safeFilename(result.id) + '.json', 'application/json'));
  document.querySelectorAll('[data-replay]').forEach(button => button.addEventListener('click', () => { replay?.close(); replay = openReplay(result.trials[Number(button.dataset.replay)], { toast }); }));
  bindChart(main);
  revealResult();
}
function trialChart(trials) {
  const high = Math.max(1, ...trials.map(item => item.speed));
  return `<div class="trial-bars">${trials.map((item, index) => {
    const tip = L(`有效轮 ${index + 1} · 速度 ${fixed(item.speed)} · ${item.correct ? '全部正确' : '未全部找回'}`, `Valid round ${index + 1} · speed ${fixed(item.speed)} · ${item.correct ? 'all correct' : 'missed'}`);
    return `<div class="chart-point" tabindex="0" role="button" data-tip="${escape(tip)}"><div style="height:${Math.max(4, item.speed / high * 85)}px;background:${item.correct ? '#8bcbb0' : '#9a7a9f'}"></div><span>${index + 1}</span></div>`;
  }).join('')}</div><p class="chart-readout" aria-live="polite"></p>`;
}
function renderPlan() {
  const plan=getPlan(data);
  const today = dateKey(new Date());
  const nextDay = plan.days.find(day => day.planned && day.date >= today && day.completed < 2);
  const weekday = { '周一': 'Mon', '周二': 'Tue', '周三': 'Wed', '周四': 'Thu', '周五': 'Fri', '周六': 'Sat', '周日': 'Sun' };
  const dayLabel = nextDay ? (getLocale() === 'en' ? weekday[nextDay.label] || nextDay.label : nextDay.label) : '';
  const nextLine = `${t('weekDone')} ${plan.completed} / ${plan.goal}。${nextDay ? `${t('nextSession')}：${dayLabel} ${nextDay.date.slice(5)}` : L('本周计划日已完成，或已超出计划日期。', 'This week’s planned days are done, or the plan window has passed.')}`;
  main.innerHTML=heading('给专注，一个长期的节奏。','参考你提供的 90 天手册，每周安排三天，每天两次标准练习。','<span class="subtle-label">第 '+plan.day+' / 90 天</span>')+`
    <p class="plan-next">${escape(nextLine)}</p><div class="section-gap"><button class="button" data-action="train">${L('开始下一次标准练习', 'Start the next standard practice')}</button></div>
    <section class="panel"><div class="panel-title"><h2>我的计划</h2><span>周一、周三、周五建议练习</span></div><div class="settings-panel" style="display:grid;grid-template-columns:1fr 1fr auto;gap:20px;align-items:end"><div class="setting-field"><label for="plan-start">开始日期</label><input id="plan-start" type="date" value="${escape(data.plan.startDate)}"></div><div class="setting-field"><label for="weekly-goal">每周标准训练目标</label><select id="weekly-goal">${[2,3,4,6,8,10].map(value=>`<option value="${value}" ${value===data.plan.weeklyGoal?'selected':''}>${value} 次</option>`).join('')}</select></div><button class="button" id="save-plan" style="margin-bottom:16px">保存计划</button></div></section>
    <div class="plan-phases">${[{title:'建立基础',days:'第 1–30 天',body:'以稳定坐姿熟悉目标识别与动态追踪，固定屏幕和观看距离。'},{title:'巩固专注',days:'第 31–60 天',body:'继续坐姿训练。手册中的双脚站立作为可选附加任务，按实际能力决定。'},{title:'稳定进阶',days:'第 61–90 天',body:'保持可持续的练习节奏。手册中的平衡任务可选，在适当指导下进行。'}].map((item,index)=>`<section class="phase-card ${index===plan.phase.index-1?'active':''}"><span>${item.days}</span><h3>${item.title}</h3><p>${item.body}</p></section>`).join('')}</div>
    <div class="panel-title"><h2>13 周练习进度</h2><span>标准训练完成后自动计入</span></div><div class="week-grid">${plan.weeks.map(week=>`<div class="plan-week ${week.index===plan.week?'current':''}"><h3>第 ${week.index} 周</h3><p>${week.start.slice(5)} 至 ${week.end.slice(5)}</p><strong>${week.completed}<small style="font-size:12px;color:var(--muted)"> / ${data.plan.weeklyGoal} 次</small></strong></div>`).join('')}</div><div class="notice">在第 30、60、90 天回看自己的训练成绩与主观备注。阶段时间可按实际情况调整，默认训练始终采用坐姿。</div>`;
  document.querySelector('#save-plan').addEventListener('click',()=>{
    try{const start=document.querySelector('#plan-start').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||dateKey(new Date(start+'T12:00:00'))!==start)throw new Error('请选择有效的开始日期。');const next=freshData();next.plan={startDate:start,weeklyGoal:Number(document.querySelector('#weekly-goal').value)};persist(next);renderPlan();toast('训练计划已保存');}catch(error){toast(error.message);}
  });
}
function renderGuide() {
  main.innerHTML = heading('先了解规则，再开始练习。', '训练方式、显示校准、计分和方法来源。') + `<div class="guide-content"><section class="panel lang-en"><h2>Guide</h2><p>Practice stores a speed index. A controlled session stores a candidate threshold, and that value stays empty when the round, reversal, boundary, or display rules are not met. The two numbers are not interchangeable, not an official NeuroTracker or NeuroTrackerX score, and not a medical diagnosis. Calibration and the distance check are still required before a controlled session. A phase preview is not saved. Pausing drops the current unanswered round and repeats it at the same speed. Records stay in this browser. References: Levitt 1971, https://doi.org/10.1121/1.1912375 ; Faubert 2013, https://doi.org/10.1038/srep01154 ; Plourde, Corbeil and Faubert 2017, https://doi.org/10.1371/journal.pone.0188373 .</p></section><div class="lang-zh">${steps()}
    <section class="panel section-gap scoring-basis" id="scoring-basis"><h2>评分依据</h2>
      <p>Focus Lab 的成绩是本应用在自有任务和相对速度尺度上估计的速度阈值，不是 NeuroTracker / NeuroTrackerX 官方分数，也不能与其成绩互换。受控测评的候选规则采用心理物理学中常见的「一对一对」（1-up/1-down）自适应阶梯思路（Levitt, 1971）：有效试次全部选对则升速，否则降速；在满足本协议的轮数、反转和边界规则后，取最后 6 次反转速度的几何平均值作为估计。任务结构（多目标追踪、先标记再运动、最后识别）参考已发表的三维多目标追踪速度阈值研究（如 Faubert, 2013；Plourde, Corbeil &amp; Faubert, 2017），但具体轮数、步长、起始速度、停止规则和估计公式由本产品独立规定，也尚未完成本产品的真人信度、效度与常模研究。该分数不是医学诊断。</p>
      <h3>日常练习的速度指数</h3>
      <p>日常练习的成绩不是上面的阈值估计，而是本应用的练习速度指数。有效轮全部选对则升速，否则降速，倍率按已经计入的有效轮变化：前 5 轮为 1.15，第 6–10 轮为 1.10，其后为 1.05，速度限制在 0.1–4.0。指数取这些有效轮后半段速度的几何平均。它不使用一对一对的反转记录，也不取最后 6 次反转速度的几何平均。</p>
      <h3>受控测评的候选估计</h3>
      <p>只有受控测评使用上面的一对一对阶梯，并在轮数、反转和边界规则都满足时，才把最后 6 次反转速度的几何平均值当作估计。条件不足时估计留空，不会改填练习速度指数。</p>
      <h3>参考文献</h3>
      <ol class="scoring-refs">
        <li>Levitt, H. (1971). Transformed up-down methods in psychoacoustics. The Journal of the Acoustical Society of America, 49(2B), 467–477. <a href="https://doi.org/10.1121/1.1912375" target="_blank" rel="noopener noreferrer">https://doi.org/10.1121/1.1912375</a></li>
        <li>Faubert, J. (2013). Professional athletes have extraordinary skills for rapidly learning complex and neutral dynamic visual scenes. Scientific Reports, 3, 1154. <a href="https://doi.org/10.1038/srep01154" target="_blank" rel="noopener noreferrer">https://doi.org/10.1038/srep01154</a></li>
        <li>Plourde, M., Corbeil, M.-E., &amp; Faubert, J. (2017). Effect of age and stereopsis on a multiple-object tracking task. PLoS ONE, 12(12), e0188373. <a href="https://doi.org/10.1371/journal.pone.0188373" target="_blank" rel="noopener noreferrer">https://doi.org/10.1371/journal.pone.0188373</a></li>
      </ol>
      <p>以上文献只说明阶梯思路和已发表的三维多目标追踪任务结构。它们不是本产品的用户结果，也不能把 Focus Lab 的速度换成那些研究或商业程序的分数。</p>
    </section>
    <section class="panel section-gap"><h2>日常练习与受控测评</h2><p>日常练习提供 2–4 个目标、5／20 轮与可选运动时长。20 个有效轮的练习计入 90 天计划。受控测评固定 8 球、4 目标、2 秒识别、8 秒追踪和 0.8 起始速度，开始前完成显示校准并确认观看距离。</p><p>受控测评是待验证的实验协议：最少收集 30 个有效轮和 8 次方向反转，最多 60 个有效轮。取最后 6 次反转速度的几何平均。反转不足、有效轮不够或触边超过 3 次时，阈值留空。20 轮日常练习仍采用后半程有效轮的速度指数。</p></section>
    <section class="panel section-gap"><h2>暂停、中断与画面质量</h2><p>每轮由浏览器画面刷新驱动计时。手动暂停、切到后台、失去焦点或长帧，会将当前未答轮排除；继续时以相同速度重新随机，不更新阶梯。每次尝试和原因均保留。受控测评期间改变窗口、全屏或显示缩放后，应结束本次并重新开始。</p><p>本版的暂定质量规则是单帧间隔不超过 250 毫秒、追踪平均刷新不低于 24 帧／秒、阶段超时不超过 100 毫秒。这些是本产品的工程规则，支持设备与可靠性仍需验证。浏览器记录的是呈现时间估计，无法直接测出屏幕物理发光时刻。</p></section>
    <section class="panel section-gap"><h2>校准与成绩比较</h2><p>使用标准卡片短边或尺子估计像素与物理尺寸，并手动填写眼睛到屏幕的距离。保持坐姿、距离、屏幕与浏览器缩放一致。普通屏幕显示三维透视，不包含双目立体显示。</p><p>成绩曲线只连接模式、起始速度、协议、评分、运动模型、画面尺寸和校准配置相同的会话。旧记录保留原分数，单独比较。旧版没有记录的时序和轨迹不会补造。</p></section>
    <section class="panel section-gap"><h2>调速规则</h2><p>日常练习前 5 轮调速倍率 1.15，第 6–10 轮为 1.10，后续为 1.05；全对加速，否则减速。受控测评在对数速度上等幅上下调整，按反转数量逐步缩小步长；速度范围都是 0.1–4.0。该速度是本应用的相对尺度。</p><p>从 8 球中固定选择 4 球且全部正确，随机全对概率为 1/70；整轮全对率与目标命中比例分别显示。本版本成绩用于回看任务表现，不生成综合认知分或预期疗效。</p></section>
    <section class="panel section-gap source-links"><h2>研究方法与开源来源</h2><p>三维场景采用 <a href="https://github.com/mrdoob/three.js/tree/r182" target="_blank" rel="noopener noreferrer">Three.js r182</a>，保留 <a href="./vendor/THREE-LICENSE.txt" target="_blank" rel="noopener noreferrer">MIT 许可证</a>。训练流程参考 <a href="https://github.com/flowersteam/cognitive-testbattery" target="_blank" rel="noopener noreferrer">cognitive-testbattery</a>。</p><p>测量设计参考 <a href="https://psychopy.org/api/data.html#psychopy.data.StairHandler" target="_blank" rel="noopener noreferrer">PsychoPy 阶梯方法</a>、<a href="https://www.jspsych.org/v8/plugins/virtual-chinrest/" target="_blank" rel="noopener noreferrer">jsPsych 校准思路</a>及<a href="https://www.jspsych.org/v8/overview/timing-accuracy/" target="_blank" rel="noopener noreferrer">浏览器计时说明</a>。本页面自行实现相关逻辑，具体轮数、步长和质量界限属于本产品候选设计。</p><p>数据字段参考 <a href="https://bids-specification.readthedocs.io/en/stable/modality-specific-files/behavioral-experiments.html" target="_blank" rel="noopener noreferrer">BIDS 行为数据规范</a>；当前导出为逐轮／事件 TSV 和 JSON 字典，不宣称完整数据集合规。多目标追踪成绩的改善与其他能力迁移需要独立验证，可参考 <a href="https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2020.00196/full" target="_blank" rel="noopener noreferrer">84 人随机对照研究</a>。</p></section>
    <section class="panel section-gap"><h2>计划、回放与记录</h2><p>90 天计划沿用你提供的 Everyday Focus 手册节奏，默认周一、三、五各两次标准练习。第 30、60、90 天可回看同条件成绩和备注。站立、平衡等附加活动为可选，默认坐姿。</p><p>新记录保存轨迹种子、有效性、帧统计、阶段和响应事件。详情中的回放用于核对轨迹，不计入成绩。记录留在当前浏览器，成绩页可导出 JSON 备份、逐轮表、事件表和字段说明；不同设备分别保存。</p></section></div></div>`;
}
function downloadFile(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportData() {
  try {
    let stored;
    if (storageError) stored = localStorage.getItem('focus-tracker.v1');
    else {
      const backup = freshData();
      for (const record of unsavedRecords.values()) {
        const index = backup.sessions.findIndex(item => item.id === record.id);
        if (index < 0) backup.sessions.push(record); else backup.sessions[index] = record;
      }
      stored = JSON.stringify(backup, null, 2);
    }
    downloadFile(stored || '{}', 'focus-lab-' + dateKey() + '.json', 'application/json');
    toast('备份已导出' + (unsavedRecords.size ? '，包含尚未写入本机的完整记录。' : ''));
  }
  catch (error) { toast('导出失败。' + error.message); }
}
function downloadResearch(kind) {
  try {
    const records = freshData().sessions;
    const content = kind === 'trials' ? exportTrialTSV(records) : kind === 'events' ? exportEventTSV(records) : exportDataDictionary();
    downloadFile(typeof content === 'string' ? content : JSON.stringify(content, null, 2), 'focus-lab-' + dateKey() + '-' + kind + (kind === 'dictionary' ? '.json' : '.tsv'), kind === 'dictionary' ? 'application/json' : 'text/tab-separated-values;charset=utf-8');
    toast('分析文件已导出');
  } catch (error) { toast('导出失败。' + error.message); }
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
}
async function enterPage(element) {
  stopPageMotion();
  if (!element || reducedMotion() || document.body.classList.contains('is-tracking')) return;
  try {
    const motion = await loadMotion();
    if (!element.isConnected || document.body.classList.contains('is-tracking')) return;
    pageMotion = motion.animate(element, { opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0px)'] }, { duration: 0.2, ease: [0.16, 1, 0.3, 1] });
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
  next = normalizeRoute(next);
  const routeChanged = next !== route;
  if (trainingView?.active && next !== route) { history.replaceState(null, '', '#' + route); askLeave(next); return; }
  stopPageMotion();
  destroyTour();
  replay?.close(); replay = null;
  if (trainingView) { trainingView.destroy(); trainingView = null; }
  document.body.classList.remove('is-tracking');
  route = next;
  history.replaceState(null, '', '#' + next);
  document.querySelector('#breadcrumb').textContent = t(routeKeys[next]);
  document.querySelectorAll('[data-page]').forEach(link => {
    link.classList.toggle('active', link.dataset.page === next);
    if (link.dataset.page === next) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  closeLandingMenu();
  setShell(next !== 'home');
  if (next === 'home') {
    showSharedOrigin();
    window.scrollTo(0, 0);
    enterPage(document.querySelector('#landing-top'));
    if (routeChanged) focusPage(next);
    return;
  }
  try { if (!storageError) data = loadData(); } catch (error) { storageError = error.message; }
  try {
    ({ dashboard: renderDashboard, training: renderTraining, history: renderHistory, plan: renderPlan, guide: renderGuide, result: renderResult })[next]();
  } catch (error) {
    main.innerHTML = heading(L('这一页暂时打不开。', 'This page did not open.'), L('记录内容异常，页面已停在安全状态。', 'The saved record looks damaged, so the page stopped safely.')) + notice(error.message);
  }
  window.scrollTo(0, 0);
  if (next !== 'training') enterPage(main);
  if (routeChanged) focusPage(next);
}
document.addEventListener('click', event => {
  if (!event.target.closest('.landing-bar')) closeLandingMenu();
  const menuButton = event.target.closest('#landing-menu');
  if (menuButton) {
    event.preventDefault();
    const nav = document.querySelector('#landing-nav');
    const open = !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', open);
    menuButton.setAttribute('aria-expanded', String(open));
    return;
  }
  const language = event.target.closest('.lang-toggle');
  if (language) {
    event.preventDefault();
    if (trainingView?.active) { toast(L('训练进行中，完成或结束后再切换语言。', 'Finish or leave the session before changing language.')); return; }
    setLocale(getLocale() === 'en' ? 'zh' : 'en');
    showSharedOrigin();
    if (route && route !== 'home') navigate(route);
    return;
  }
  if (event.target.closest('#open-tour')) {
    event.preventDefault();
    try { sessionStorage.setItem('focus-lab.tour-now', '1'); } catch { /* the training page can still open the guide */ }
    navigate('training');
    return;
  }
  const scroll = event.target.closest('[data-scroll]');
  if (scroll) {
    event.preventDefault();
    closeLandingMenu();
    document.getElementById(scroll.dataset.scroll)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  const nav = event.target.closest('[data-page]');
  if (nav) { event.preventDefault(); closeLandingMenu(); if (nav.dataset.page !== route) navigate(nav.dataset.page); return; }
  const action = event.target.closest('[data-action]');
  if (action) {
    const name = action.dataset.action;
    if (name === 'export') exportData();
    else if (name === 'export-trials') downloadResearch('trials');
    else if (name === 'export-events') downloadResearch('events');
    else if (name === 'export-dictionary') downloadResearch('dictionary');
    else if (['train', 'quick', 'assess'].includes(name)) {
      if (!trainingView?.active) {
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
window.addEventListener('beforeunload', event => { if (trainingView?.active || unsavedRecords.size) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('hashchange', () => { const next = normalizeRoute(location.hash.slice(1)); if (next !== route) navigate(next); });
window.addEventListener('storage', event => { if (event.key === 'focus-tracker.v1' && !trainingView?.active) { try { data = loadData(); navigate(route); } catch (error) { toast(error.message); } } });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.querySelector('#landing-nav.is-open')) {
    event.preventDefault();
    closeLandingMenu();
    document.querySelector('#landing-menu')?.focus();
  }
  trainingView?.keydown(event);
});
document.querySelector('#date-label').textContent = new Date().toLocaleDateString(getLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
applyStatic();
navigate(normalizeRoute(location.hash.slice(1)));
