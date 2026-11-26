import { TrackingEngine } from './engine.js';
import { loadData, saveData, defaultData, normalizeSettings, adjustSpeed, summarizeSession, getPlan, getStats, dateKey, makeId } from './model.js';

const main = document.querySelector('main');
const labels = { dashboard: '训练总览', training: '追踪训练', history: '成绩记录', plan: '90 天计划', guide: '训练指南', result: '本次成绩' };
const playIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.5v13l10-6.5z"/></svg>';
let data;
let storageError = '';
try { data = loadData(); } catch (error) { data = defaultData(); storageError = error.message; }
let route = '';
let engine = null;
let session = null;
let phase = 'idle';
let selected = [];
let targets = [];
let ticker = null;
let deadline = 0;
let remaining = 0;
let paused = false;
let savedResult = null;
let leavingFor = null;
let toastTimer;
let engineError = '';

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function fixed(value) { return Number.isFinite(value) ? value.toFixed(2) : '—'; }
function formatDate(value) { return new Date(value).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); }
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
  return `<div class="page-heading"><div><div class="eyebrow">YOUR DAILY FOCUS</div><h1>${title}</h1><p>${description}</p></div>${right}</div>`;
}
function ballArtwork() {
  const balls = [[15,23,39],[49,9,43],[77,34,31],[27,61,32],[65,70,44],[11,78,24],[49,43,27],[81,83,26]];
  return `<div class="hero-balls" aria-hidden="true"><div class="hero-box"></div>${balls.map(([left,top,size]) => `<i class="hero-ball" style="left:${left}%;top:${top}%;width:${size}px;height:${size}px"></i>`).join('')}<span class="hero-cross">+</span></div>`;
}
function chart(sessions, id = '') {
  if (!sessions.length) return `<div class="chart-empty"><strong>你的第一条成长曲线，从这里开始</strong><p>完成一次标准训练后，在这里查看自己的速度变化</p></div>`;
  const values = sessions.slice(-12).map(item => ({ ...item, score: item.score ?? item.summary?.score ?? summarizeSession(item.trials).score }));
  const high = Math.max(1, ...values.map(item => item.score)) * 1.15;
  const width = 680, height = 150, pad = 24;
  const points = values.map((item,index) => [values.length === 1 ? width / 2 : pad + index * (width - pad*2) / (values.length - 1), height - item.score / high * (height-25)]);
  const line = points.map(point => point.join(',')).join(' ');
  return `<svg class="chart-svg" viewBox="0 0 ${width} 178" role="img" aria-label="最近${values.length}次标准训练速度指数趋势">${[30,70,110,150].map(y => `<line x1="12" y1="${y}" x2="668" y2="${y}" stroke="#ffffff0b"/>`).join('')}<defs><linearGradient id="area${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b8a8ff" stop-opacity=".18"/><stop offset="1" stop-color="#b8a8ff" stop-opacity="0"/></linearGradient></defs><polygon points="${points[0][0]},155 ${line} ${points.at(-1)[0]},155" fill="url(#area${id})"/><polyline points="${line}" fill="none" stroke="#b8a8ff" stroke-width="2.5"/>${points.map(([x,y],index) => `<circle cx="${x}" cy="${y}" r="4" fill="#b8a8ff"/><text x="${x}" y="${y-11}" text-anchor="middle" fill="#c8c1e2" font-size="10">${fixed(values[index].score)}</text>`).join('')}</svg><div class="chart-labels"><span>${formatDate(values[0].finishedAt)}</span><span>同目标数、轮数与时长比较</span><span>${formatDate(values.at(-1).finishedAt)}</span></div>`;
}
function steps() {
  return `<div class="guide-strip"><div class="guide-step"><span class="step-num">1</span><div><strong>识别目标</strong><p>记住高亮的目标球。</p></div></div><div class="guide-step"><span class="step-num">2</span><div><strong>持续追踪</strong><p>颜色消失后，跟随目标移动。</p></div></div><div class="guide-step"><span class="step-num">3</span><div><strong>回忆并选择</strong><p>运动停止后，选出最初的目标。</p></div></div></div>`;
}
function renderDashboard() {
  const stats = getStats(data);
  const plan = getPlan(data);
  main.innerHTML = heading('每一次专注，都算数。', '给注意力留一点时间，让追踪变得更从容。', '<span class="subtle-label">个人训练面板</span>') + notice(storageError) + `
    <div class="dashboard-layout"><div>
      <section class="hero-card"><div class="hero-copy"><span class="tag">MULTIPLE OBJECT TRACKING</span><h2>在动态中，<br>找到你的专注。</h2><p>记住目标，跟随移动，再找出它们。<br>让每一轮难度随你的表现调整。</p><button class="button" data-action="train">${playIcon} 开始今日训练</button></div>${ballArtwork()}</section>
      <div class="metrics-row"><div class="metric-card"><div class="metric-label">最近标准训练</div><div class="metric-value">${fixed(stats.lastScore)}<small>速度指数</small></div><div class="metric-foot">4 目标 · 20 轮 · 8 秒</div></div><div class="metric-card"><div class="metric-label">累计完成</div><div class="metric-value">${stats.totalSessions}<small>次训练</small></div><div class="metric-foot">含快速体验和标准训练</div></div><div class="metric-card"><div class="metric-label">累计专注时间</div><div class="metric-value">${Math.round(stats.minutes)}<small>分钟</small></div><div class="metric-foot">来自已完成练习的实际用时</div></div></div>
      <section class="panel chart-panel"><div class="panel-title"><h2>看见你的进步</h2><button class="text-link" data-action="history">全部记录</button></div>${chart(stats.trend, 'dashboard')}</section>
    </div><div class="week-panel">
      <section class="panel"><div class="panel-title"><h2>本周训练</h2><span>每周目标</span></div><div class="week-count">${plan.completed}<small> / ${plan.goal} 次</small></div><p class="caption">完成标准训练，逐步建立节奏。</p><div class="meter"><i style="width:${Math.min(100, plan.completed / plan.goal * 100)}%"></i></div><div class="week-days">${plan.days.map(day => `<div class="week-day"><div class="day-circle ${day.planned ? 'planned' : ''} ${day.completed ? 'done' : ''} ${day.date === dateKey(new Date()) ? 'today' : ''}">${day.completed ? '✓' : day.date.slice(8)}</div>${day.label}</div>`).join('')}</div></section>
      <section class="panel"><div class="panel-title"><h2>90 天专注计划</h2><span>第 ${plan.day} 天</span></div><div class="plan-stage"><div class="stage-graphic">◎</div><div><strong>${escape(plan.phase.title)}</strong><p>第 ${plan.week} 周 / 共 13 周</p></div></div><p class="caption">从稳定坐姿开始。按自己的节奏，记录每一次练习与感受。</p><button class="button secondary wide" data-action="plan">查看我的计划</button></section>
      <div class="caption" style="padding:0 4px">第一次体验？先用 5 轮熟悉规则。<br><button class="text-link" data-action="quick">快速体验</button> <span>· 约 1–2 分钟</span></div>
    </div></div>${steps()}`;
}
function renderTraining() {
  const settings = data.settings;
  main.innerHTML = heading('把注意力，留给目标。', '8 个球，多个目标。记住、追踪，然后找回它们。', '<button class="button ghost small" data-action="guide">训练说明</button>') + `
    <div class="training-layout"><div id="training-surface">
      <section class="arena-card" id="arena-card"><div class="arena-top"><strong id="speed-label">当前速度 ${fixed(settings.speed)}</strong><span id="round-label">准备开始</span><div class="arena-controls"><button id="pause-button" disabled>暂停</button><button id="fullscreen-button">全屏</button></div></div><div class="arena" id="arena"><div class="arena-message" id="arena-message"><div class="arena-symbol">◎</div><h2>准备好追踪了吗？</h2><p id="start-description">先记住高亮目标。它们移动时保持追踪，停下后再选出目标。</p><button class="button" id="start-button">${playIcon} 开始标准训练</button></div></div><div class="arena-hint"><strong id="phase-label" aria-live="polite">选择设置，准备开始</strong><div class="phase-steps"><span data-phase="identify">识别目标</span><span data-phase="track">持续追踪</span><span data-phase="recall">回忆选择</span></div></div><div class="trial-progress" id="trial-progress">${Array.from({length:settings.trials}, () => '<i class="trial-dot"></i>').join('')}</div></section>
      <div class="selection-row" id="selection-row" aria-label="选择球的编号">${Array.from({length:8},(_,index) => `<button class="number-button" data-ball="${index}" disabled aria-label="选择${index+1}号球" aria-pressed="false">${index+1}</button>`).join('')}</div><div class="recall-actions"><p id="selection-label">移动停止后，可点击球体或使用数字键 1–8。</p><button class="button" id="submit-button" disabled>确认选择 <span id="selection-count">0 / ${settings.targets}</span></button></div>
    </div><aside class="panel settings-panel"><div class="settings-title"><h3>本次训练设置</h3><p class="caption">8 个球 · 三维透视场景</p></div>
      <div class="setting-field"><label for="targets">追踪目标</label><select id="targets"><option value="2">2 个 · 入门</option><option value="3">3 个 · 进阶</option><option value="4">4 个 · 标准</option></select></div>
      <div class="setting-field"><label for="trials">训练长度</label><select id="trials"><option value="20">20 轮 · 标准训练</option><option value="5">5 轮 · 快速体验</option></select></div>
      <div class="setting-field"><label for="trackingSeconds">每轮运动时间</label><select id="trackingSeconds"><option value="5">5 秒</option><option value="8">8 秒 · 标准</option><option value="12">12 秒</option></select></div>
      <div class="setting-field"><label for="speed">起始速度指数</label><input id="speed" type="number" min="0.1" max="4" step="0.1" value="${settings.speed}"></div>
      <button class="button secondary wide" id="save-settings">应用设置</button><hr><h3>保持自己的节奏</h3><p class="caption">全选正确，下一轮加速。漏选或选错，下一轮减速。每次只关注目标，中心十字可作注视参考。</p><p class="caption">默认坐姿练习，保持相同屏幕和观看距离，便于比较自己的成绩。</p><button class="text-button" id="quit-button" disabled>结束本次练习</button>
    </aside></div><div id="training-error"></div>`;
  ['targets','trials','trackingSeconds'].forEach(key => { document.getElementById(key).value = settings[key]; });
  try {
    engine = new TrackingEngine(document.getElementById('arena'), { onSelection: toggleBall, onError: handleEngineError });
    engineError = '';
  } catch (error) {
    engineError = error.message;
    document.querySelector('#start-button').disabled = true;
    document.querySelector('#start-description').textContent = '当前浏览器无法启动 3D 场景。请打开浏览器硬件加速后重试。';
    document.querySelector('#training-error').innerHTML = notice('3D 渲染未启动。' + error.message);
  }
  document.querySelector('#start-button').addEventListener('click', startSession);
  document.querySelector('#save-settings').addEventListener('click', applySettings);
  document.querySelector('#pause-button').addEventListener('click', () => paused ? resumeSession() : pauseSession());
  document.querySelector('#quit-button').addEventListener('click', () => askLeave('dashboard'));
  document.querySelector('#submit-button').addEventListener('click', submitTrial);
  document.querySelectorAll('[data-ball]').forEach(button => button.addEventListener('click', () => toggleBall(Number(button.dataset.ball))));
  document.querySelector('#fullscreen-button').addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.querySelector('#training-surface').requestFullscreen(); }
    catch { toast('当前浏览器未允许全屏，可直接在页面中训练。'); }
  });
  updateStartLabel();
  document.querySelector('#trials').addEventListener('change', updateStartLabel);
}
function updateStartLabel() {
  const quick = document.querySelector('#trials').value === '5';
  document.querySelector('#start-button').innerHTML = playIcon + (quick ? '开始快速体验' : '开始标准训练');
}
function handleEngineError(error) {
  engineError = error.message;
  if (session) {
    pauseSession();
    document.querySelector('#pause-button').disabled = true;
    document.querySelector('#arena-message').innerHTML = '<h2>训练画面已中断</h2><p>计时已暂停。请结束本次练习后刷新页面，重新启动三维场景。</p>';
  }
  document.querySelector('#training-error').innerHTML = notice('3D 画面暂不可用。' + error.message);
}
function readSettings() {
  return normalizeSettings(Object.fromEntries(['targets','trials','speed','trackingSeconds'].map(key => [key,Number(document.getElementById(key).value)])));
}
function applySettings() {
  try { const next = freshData(); next.settings = readSettings(); persist(next); toast('训练设置已保存'); }
  catch (error) { toast(error.message); }
}
function startSession() {
  if (session || !engine || engineError) return;
  try {
    const settings = readSettings();
    const next = freshData(); next.settings = settings; persist(next);
    session = { id: makeId(), startedAt: new Date().toISOString(), settings, trials: [], activeMs: 0, currentSpeed: settings.speed };
    document.querySelector('#arena-message').hidden = true;
    document.querySelectorAll('.settings-panel input,.settings-panel select,#save-settings').forEach(element => { element.disabled = true; });
    document.querySelector('#pause-button').disabled = false;
    document.querySelector('#quit-button').disabled = false;
    nextTrial();
  } catch (error) { toast(error.message); }
}
function chooseTargets(count) {
  const choices = Array.from({length:8},(_,i) => i);
  for (let i = choices.length-1; i>0; i--) {
    const random = new Uint32Array(1); crypto.getRandomValues(random);
    const j = Math.floor(random[0] / 4294967296 * (i+1));
    [choices[i],choices[j]] = [choices[j],choices[i]];
  }
  return choices.slice(0,count);
}
function nextTrial() {
  selected = [];
  targets = chooseTargets(session.settings.targets);
  session.trialStartedAt = performance.now();
  engine.newTrial({ targets, speed: session.currentSpeed });
  phase = 'identify';
  paused = false;
  updateTrainingUI();
  schedule(2500);
}
function schedule(milliseconds) {
  clearInterval(ticker);
  remaining = milliseconds;
  deadline = performance.now() + milliseconds;
  ticker = setInterval(() => {
    if (!session || paused) return;
    const delta = Math.max(0, deadline - performance.now());
    if (phase === 'track') document.querySelector('#phase-label').textContent = '持续追踪 · ' + Math.ceil(delta/1000) + ' 秒';
    if (delta <= 0) { clearInterval(ticker); ticker = null; advancePhase(); }
  }, 50);
}
function advancePhase() {
  if (!session || paused) return;
  if (phase === 'identify') {
    phase = 'track'; engine.setStage({phase, targets, selected:[], speed: session.currentSpeed});
    updateTrainingUI(); schedule(session.settings.trackingSeconds*1000);
  } else if (phase === 'track') {
    phase = 'recall'; session.recallStartedAt = performance.now();
    engine.setStage({phase, targets, selected:[]}); updateTrainingUI();
  } else if (phase === 'feedback') {
    if (session.trials.length >= session.settings.trials) completeSession(); else nextTrial();
  }
}
function toggleBall(id) {
  if (!session || phase !== 'recall' || paused) return;
  if (selected.includes(id)) selected = selected.filter(value => value !== id);
  else if (selected.length < session.settings.targets) selected.push(id);
  else { toast('已选满目标数，可先取消一个再修改。'); return; }
  engine.setSelection(selected);
  updateTrainingUI();
}
function submitTrial() {
  if (!session || phase !== 'recall' || paused || selected.length !== session.settings.targets) return;
  const hits = selected.filter(id => targets.includes(id)).length;
  const correct = hits === targets.length;
  session.trials.push({ speed: session.currentSpeed, correct, hits, targetCount: targets.length, targets: [...targets], selected: [...selected], responseSeconds: Math.round((performance.now()-session.recallStartedAt)/10)/100 });
  session.currentSpeed = adjustSpeed(session.currentSpeed, correct, session.trials.length-1);
  phase = 'feedback';
  engine.setStage({phase,targets,selected});
  updateTrainingUI(); schedule(1500);
}
function updateTrainingUI() {
  if (!session) return;
  const round = Math.min(session.settings.trials,session.trials.length + (phase === 'feedback' ? 0 : 1));
  document.querySelector('#round-label').textContent = `第 ${round} / ${session.settings.trials} 轮`;
  const trialSpeed = phase === 'feedback' ? session.trials.at(-1).speed : session.currentSpeed;
  document.querySelector('#speed-label').textContent = '当前速度 ' + fixed(trialSpeed);
  const phaseText = {identify:`记住 ${session.settings.targets} 个高亮目标`,track:'持续追踪',recall:`请选择最初的 ${session.settings.targets} 个目标`,feedback: session.trials.at(-1)?.correct ? '全部正确 · 下一轮加速' : `找对 ${session.trials.at(-1)?.hits} / ${session.settings.targets} · 下一轮减速`};
  document.querySelector('#phase-label').textContent = paused ? '练习已暂停' : phaseText[phase];
  document.querySelectorAll('[data-phase]').forEach(element => element.classList.toggle('current',element.dataset.phase === phase));
  document.querySelectorAll('[data-ball]').forEach(button => {
    const active = selected.includes(Number(button.dataset.ball));
    button.classList.toggle('selected',active); button.setAttribute('aria-pressed',String(active));
    button.disabled = phase !== 'recall' || paused;
  });
  document.querySelector('#selection-count').textContent = `${selected.length} / ${session.settings.targets}`;
  document.querySelector('#selection-label').textContent = phase === 'recall' ? '点击球体或按数字键选择，按 Enter 确认。' : '移动停止后，再找回最初的目标。';
  document.querySelector('#submit-button').disabled = phase !== 'recall' || paused || selected.length !== session.settings.targets;
  document.querySelector('#trial-progress').innerHTML = Array.from({length:session.settings.trials},(_,i) => `<i class="trial-dot ${session.trials[i] ? session.trials[i].correct ? 'correct' : 'wrong' : i === session.trials.length ? 'current' : ''}"></i>`).join('');
}
function pauseSession() {
  if (!session || paused) return;
  paused = true;
  remaining = Math.max(0,deadline-performance.now());
  session.pauseStartedAt = performance.now();
  clearInterval(ticker); ticker=null; engine.stop();
  document.querySelector('#pause-button').textContent = '继续';
  const overlay = document.querySelector('#arena-message'); overlay.hidden=false;
  overlay.innerHTML = '<div class="arena-symbol">Ⅱ</div><h2>停一会儿，也没关系。</h2><p>画面和计时都已暂停，准备好了再继续。</p><button class="button" id="resume-button">继续本次练习</button>';
  document.querySelector('#resume-button').addEventListener('click',resumeSession);
  updateTrainingUI();
}
function resumeSession() {
  if (!session || !paused || document.hidden || engineError) return;
  const pauseDuration = performance.now()-session.pauseStartedAt;
  session.pausedMs = (session.pausedMs || 0)+pauseDuration;
  if (phase === 'recall') session.recallStartedAt += pauseDuration;
  paused = false;
  document.querySelector('#arena-message').hidden=true;
  document.querySelector('#pause-button').textContent = '暂停';
  engine.start();
  if (phase !== 'recall') schedule(remaining);
  updateTrainingUI();
}
function finishRecord(complete) {
  const durationSeconds = Math.max(0,Math.round((Date.now()-Date.parse(session.startedAt)-(session.pausedMs||0)-(paused ? performance.now()-session.pauseStartedAt : 0))/1000));
  return { id:session.id, startedAt:session.startedAt, finishedAt:new Date().toISOString(), durationSeconds, settings:session.settings, trials:session.trials, completed:complete, summary:session.trials.length ? summarizeSession(session.trials) : null, note:'' };
}
function saveRecord(record) {
  const next = freshData();
  if (!next.sessions.some(item => item.id === record.id)) next.sessions.push(record);
  persist(next);
}
function completeSession() {
  if (!session) return;
  clearInterval(ticker);ticker=null;
  savedResult = finishRecord(true);
  try { saveRecord(savedResult); savedResult.persisted=true; }
  catch (error) { savedResult.persisted=false; savedResult.saveError=error.message; }
  session=null; paused=false; phase='idle';
  if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  navigate('result');
}
function askLeave(next) {
  if (!session) return navigate(next);
  leavingFor = next;
  pauseSession();
  document.querySelector('#confirm-dialog').showModal();
}
function stopSessionAndLeave() {
  const destination = leavingFor || 'dashboard';
  if (session && session.trials.length) {
    try { saveRecord(finishRecord(false)); }
    catch (error) { toast('练习记录未能保存。' + error.message); return; }
  }
  session=null;paused=false;phase='idle';clearInterval(ticker);ticker=null;
  document.querySelector('#confirm-dialog').close();
  navigate(destination);
}
function sessionSummary(item) { return item.summary || (item.trials.length ? summarizeSession(item.trials) : { score:null,accuracy:0 }); }
function renderHistory() {
  const sessions = [...data.sessions].reverse();
  main.innerHTML = heading('留下练习的轨迹。', '每个分数，都来自你实际完成的追踪。', '<button class="button secondary small" data-action="export">导出 JSON</button>') + notice(storageError) + `<section class="panel"><div class="panel-title"><h2>训练记录</h2><span>${sessions.length} 条本机记录</span></div>${sessions.length ? `<div class="table-wrap"><table><thead><tr><th>完成时间</th><th>类型</th><th>目标 / 时长</th><th>速度指数</th><th>全对轮次比例</th><th>操作</th></tr></thead><tbody>${sessions.map(item => { const summary=sessionSummary(item);return `<tr><td>${formatDate(item.finishedAt)}</td><td><span class="status-pill ${item.completed===false?'partial':item.settings.trials===5?'quick':''}">${item.completed===false?'未完成':item.settings.trials===5?'快速体验':'标准训练'}</span></td><td>${item.settings.targets} 目标 · ${item.settings.trackingSeconds} 秒</td><td>${item.completed===false?'—':fixed(summary.score)}</td><td>${summary.accuracy}%</td><td><button class="text-link" data-result="${escape(item.id)}">详情</button></td></tr>`;}).join('')}</tbody></table></div>` : '<div class="empty-table">还没有训练记录。完成第一次练习后，成绩会保存在这里。<div class="section-gap"><button class="button" data-action="train">开始练习</button></div></div>'}</section><div class="notice">速度指数采用本版本的独立计算规则。同一目标数、轮数、运动时间及观看条件下的成绩更适合比较。</div>`;
}
function renderResult() {
  const result = savedResult;
  if (!result) { navigate('history'); return; }
  const summary = sessionSummary(result);
  main.innerHTML = heading(result.completed===false ? '这次练习，已留下记录。' : '做得不错，完成了这次专注。', result.settings.trials===5 ? '快速体验完成，继续用标准训练建立你的成长曲线。' : '看看这次追踪的实际表现。', '<button class="button secondary small" data-action="train">再练一次</button>') + `
    <section class="results-hero"><div><span class="tag">SESSION COMPLETE</span><h2 style="margin-top:15px">${result.completed===false?'未完成练习':result.settings.trials===5?'快速体验':'标准追踪训练'}</h2><p>${formatDate(result.finishedAt)} · ${result.trials.length} 轮 · ${result.settings.targets} 个目标</p></div><div class="results-metrics"><div><strong>${result.completed===false?'—':fixed(summary.score)}</strong><span>追踪速度指数</span></div><div><strong>${summary.accuracy}<small style="font-size:17px">%</small></strong><span>轮次全部正确</span></div><div><strong>${summary.correctTrials}<small style="font-size:17px">/${summary.totalTrials}</small></strong><span>全对轮次</span></div></div></section>
    <div id="result-save-state">${result.persisted===false ? notice('成绩尚未保存。' + result.saveError) + '<button class="button section-gap" id="retry-save">重试保存成绩</button>' : ''}</div>
    <div class="dashboard-layout section-gap"><section class="panel"><div class="panel-title"><h2>每轮速度与结果</h2><span>绿色为全部正确</span></div>${trialChart(result.trials)}<div class="table-wrap"><table><thead><tr><th>轮次</th><th>速度</th><th>目标命中</th><th>结果</th></tr></thead><tbody>${result.trials.map((trial,index) => `<tr><td>${index+1}</td><td>${fixed(trial.speed)}</td><td>${trial.hits} / ${trial.targetCount}</td><td style="color:${trial.correct?'var(--green)':'var(--danger)'}">${trial.correct?'全部正确':'未全部找回'}</td></tr>`).join('')}</tbody></table></div></section><aside><section class="panel"><div class="panel-title"><h2>这次练习的感受</h2></div><p class="caption">记录专注程度、环境或疲劳感，便于下次回看。</p><textarea id="session-note" class="note-input" maxlength="500" placeholder="例如，今天比较安静，最后几轮有点分心。">${escape(result.note || '')}</textarea><button class="button secondary wide section-gap" id="save-note">保存备注</button></section><section class="panel section-gap"><div class="panel-title"><h2>这个分数怎么算？</h2></div><p class="caption">取本次后半程各轮所用速度的几何平均值，形成练习速度指数。目标全部找对的轮次计为全对。</p><p class="caption">本版本采用普通屏幕的三维透视和独立调速规则。成绩仅用于回看自己的练习。</p></section><button class="button ghost wide section-gap" data-action="dashboard">返回训练总览</button></aside></div>`;
  document.querySelector('#save-note').addEventListener('click', () => {
    try { const next=freshData(); const existing=next.sessions.find(item=>item.id===result.id); if(!existing) throw new Error('请先保存本次成绩。'); existing.note=document.querySelector('#session-note').value.trim(); persist(next); result.note=existing.note;toast('备注已保存'); }
    catch(error){toast(error.message);}
  });
  document.querySelector('#retry-save')?.addEventListener('click',()=>{try{saveRecord(result);result.persisted=true;renderResult();toast('成绩已保存');}catch(error){toast(error.message);}});
}
function trialChart(trials) {
  const high=Math.max(1,...trials.map(item=>item.speed));
  return `<div style="height:125px;display:flex;align-items:flex-end;gap:6px;padding:10px 0 25px">${trials.map((item,index)=>`<div style="flex:1;min-width:0;text-align:center;font-size:10px;color:#8e97b1"><div title="第${index+1}轮 ${fixed(item.speed)}" style="height:${Math.max(4,item.speed/high*85)}px;background:${item.correct?'#8bcbb0':'#9a7a9f'};border-radius:3px 3px 0 0;margin-bottom:8px"></div>${index+1}</div>`).join('')}</div>`;
}
function renderPlan() {
  const plan=getPlan(data);
  main.innerHTML=heading('给专注，一个长期的节奏。','参考你提供的 90 天手册，每周安排三天，每天两次标准练习。','<span class="subtle-label">第 '+plan.day+' / 90 天</span>')+`
    <section class="panel"><div class="panel-title"><h2>我的计划</h2><span>周一、周三、周五建议练习</span></div><div class="settings-panel" style="display:grid;grid-template-columns:1fr 1fr auto;gap:20px;align-items:end"><div class="setting-field"><label for="plan-start">开始日期</label><input id="plan-start" type="date" value="${escape(data.plan.startDate)}"></div><div class="setting-field"><label for="weekly-goal">每周标准训练目标</label><select id="weekly-goal">${[2,3,4,6,8,10].map(value=>`<option value="${value}" ${value===data.plan.weeklyGoal?'selected':''}>${value} 次</option>`).join('')}</select></div><button class="button" id="save-plan" style="margin-bottom:16px">保存计划</button></div></section>
    <div class="plan-phases">${[{title:'建立基础',days:'第 1–30 天',body:'以稳定坐姿熟悉目标识别与动态追踪，固定屏幕和观看距离。'},{title:'巩固专注',days:'第 31–60 天',body:'继续坐姿训练。手册中的双脚站立作为可选附加任务，按实际能力决定。'},{title:'稳定进阶',days:'第 61–90 天',body:'保持可持续的练习节奏。手册中的平衡任务可选，在适当指导下进行。'}].map((item,index)=>`<section class="phase-card ${index===plan.phase.index-1?'active':''}"><span>${item.days}</span><h3>${item.title}</h3><p>${item.body}</p></section>`).join('')}</div>
    <div class="panel-title"><h2>13 周练习进度</h2><span>标准训练完成后自动计入</span></div><div class="week-grid">${plan.weeks.map(week=>`<div class="plan-week ${week.index===plan.week?'current':''}"><h3>第 ${week.index} 周</h3><p>${week.start.slice(5)} 至 ${week.end.slice(5)}</p><strong>${week.completed}<small style="font-size:12px;color:var(--muted)"> / ${data.plan.weeklyGoal} 次</small></strong></div>`).join('')}</div><div class="notice">在第 30、60、90 天回看自己的训练成绩与主观备注。阶段时间可按实际情况调整，默认训练始终采用坐姿。</div>`;
  document.querySelector('#save-plan').addEventListener('click',()=>{
    try{const start=document.querySelector('#plan-start').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||dateKey(new Date(start+'T12:00:00'))!==start)throw new Error('请选择有效的开始日期。');const next=freshData();next.plan={startDate:start,weeklyGoal:Number(document.querySelector('#weekly-goal').value)};persist(next);renderPlan();toast('训练计划已保存');}catch(error){toast(error.message);}
  });
}
function renderGuide() {
  main.innerHTML=heading('先了解规则，再开始练习。','多目标追踪的流程、计分方式和开源来源。')+`<div class="guide-content">${steps()}<section class="panel section-gap"><h2>一次训练怎么进行</h2><ol><li>从 8 个球中记住 2–4 个高亮目标，识别时间为 2.5 秒。</li><li>目标与干扰球变为同样的颜色，在三维空间中移动和交错。默认持续 8 秒。</li><li>球停止后才显示编号。点击球体、下方编号，或使用数字键 1–8 选择，再按确认或 Enter。</li><li>全选正确后加速，否则减速。标准训练 20 轮，快速体验 5 轮。可随时暂停，切到其他标签页时也会自动暂停。</li></ol></section><section class="panel section-gap"><h2>训练条件与成绩</h2><p>保持屏幕位置、观看距离和姿势一致。普通屏幕呈现三维透视，本版本未实现双目立体眼镜模式。</p><p>速度指数为本次后半程速度的几何平均值。前 5 轮调速倍率为 1.15，中间 5 轮为 1.10，后续为 1.05。全对相乘、出错相除，速度限制在 0.10–4.00。</p><p>这些是本版本的公开练习规则。成绩与 NeuroTracker 官方的速度阈值采用不同算法。历史曲线只比较目标数、轮数和运动时间相同的完整标准训练。</p></section><section class="panel section-gap"><h2>90 天计划</h2><p>根据你提供的 Everyday Focus 90-Day Playbook 第 3–4、7–8 页组织计划。默认周一、三、五各两次标准练习，每周六次。网页中的实际用时随答题速度变化。</p><p>手册包含站立和平衡附加任务，这里始终以坐姿为默认。30、60、90 天可以回看实际成绩与备注，不生成预期提升百分比。</p></section><section class="panel section-gap source-links"><h2>开源项目与来源</h2><p>实际使用 <a href="https://github.com/mrdoob/three.js/tree/r182" target="_blank" rel="noreferrer">Three.js r182</a> 实现三维场景，采用 <a href="./vendor/THREE-LICENSE.txt" target="_blank">MIT 许可证</a>，资源已放在本站。</p><p>训练任务流程参考 <a href="https://github.com/flowersteam/cognitive-testbattery" target="_blank" rel="noreferrer">cognitive-testbattery</a>（MIT）。后续移动端可参考 <a href="https://github.com/carp-dk/cognition_package" target="_blank" rel="noreferrer">cognition_package</a>（MIT），研究配置可参考 <a href="https://github.com/GeoIoan98/MultipleObjectTracking" target="_blank" rel="noreferrer">MultipleObjectTracking</a>（MIT）。</p><p>官网公开方法可见 <a href="https://docs.neurotrackerx.com/how-to-use-neurotracker/understanding-your-training-program/session-modes" target="_blank" rel="noreferrer">训练模式说明</a>。本页面为独立实现，球体渲染使用开源库，训练逻辑自行编写。</p></section><section class="panel section-gap"><h2>记录在哪里</h2><p>训练记录和设置保存在当前浏览器。右侧顶部的导出功能可下载 JSON 文件，用于备份。不同设备和浏览器分别记录。</p></section></div>`;
}
function exportData() {
  try {
    const stored=storageError ? localStorage.getItem('focus-tracker.v1') : JSON.stringify(freshData(),null,2);
    const blob=new Blob([stored||'{}'],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='focus-lab-'+dateKey(new Date())+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('训练数据已导出');
  }catch(error){toast('导出失败。'+error.message);}
}
function navigate(next) {
  if(!labels[next])next='dashboard';
  if(session&&next!==route){history.replaceState(null,'','#'+route);askLeave(next);return;}
  if(engine){engine.destroy();engine=null;}
  route=next;history.replaceState(null,'','#'+next);
  document.querySelector('#breadcrumb').textContent=labels[next];
  document.querySelectorAll('[data-page]').forEach(link=>{link.classList.toggle('active',link.dataset.page===next);if(link.dataset.page===next)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});
  try {if(!storageError)data=loadData();}catch(error){storageError=error.message;}
  ({dashboard:renderDashboard,training:renderTraining,history:renderHistory,plan:renderPlan,guide:renderGuide,result:renderResult})[next]();
  window.scrollTo(0,0);
}
document.addEventListener('click',event=>{
  const nav=event.target.closest('[data-page]');if(nav){event.preventDefault();if(nav.dataset.page!==route)navigate(nav.dataset.page);return;}
  const action=event.target.closest('[data-action]');if(action){const name=action.dataset.action;if(name==='export')exportData();else if(name==='train'||name==='quick'){if(!session){navigate('training');if(name==='quick'){document.querySelector('#trials').value='5';updateStartLabel();}}}else navigate(name);return;}
  const result=event.target.closest('[data-result]');if(result){savedResult=data.sessions.find(item=>item.id===result.dataset.result);navigate('result');}
});
document.querySelector('#export-button').addEventListener('click',exportData);
document.querySelector('#help-button').addEventListener('click',()=>navigate('guide'));
document.querySelector('#cancel-leave').addEventListener('click',()=>{document.querySelector('#confirm-dialog').close();leavingFor=null;resumeSession();});
document.querySelector('#confirm-leave').addEventListener('click',stopSessionAndLeave);
document.querySelector('#confirm-dialog').addEventListener('cancel',()=>{leavingFor=null;resumeSession();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session)pauseSession();});
window.addEventListener('beforeunload',event=>{if(session){event.preventDefault();event.returnValue='';}});
window.addEventListener('hashchange',()=>{const next=location.hash.slice(1)||'dashboard';if(next!==route)navigate(next);});
window.addEventListener('storage',event=>{if(event.key==='focus-tracker.v1'&&!session){try{data=loadData();navigate(route);}catch(error){toast(error.message);}}});
document.addEventListener('keydown',event=>{if(event.target.matches('input,textarea,select')||document.querySelector('#confirm-dialog').open)return;if(/^[1-8]$/.test(event.key)&&phase==='recall'){event.preventDefault();toggleBall(Number(event.key)-1);}else if(event.key==='Enter'&&phase==='recall'){event.preventDefault();submitTrial();}else if(event.code==='Space'&&session){event.preventDefault();paused?resumeSession():pauseSession();}});
document.querySelector('#date-label').textContent=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
navigate(location.hash.slice(1)||'dashboard');
