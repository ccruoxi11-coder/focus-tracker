import { TrackingEngine } from './engine.js?v=2.0.0';

function ids(value) {
  return Array.isArray(value) && value.every(id => Number.isInteger(id) && id >= 0 && id < 8)
    && new Set(value).size === value.length;
}

function replayDuration(trial) {
  if (Number.isFinite(trial.simulationMs) && trial.simulationMs >= 0) {
    return { milliseconds: trial.simulationMs, source: 'simulation' };
  }
  const phases = trial.phases ?? trial.phaseTimings ?? trial.stages ?? trial.timings ?? trial.timing;
  const track = Array.isArray(phases) ? phases.find(item => item.phase === 'track' || item.stage === 'track') : phases?.track;
  if (track) {
    const begin = track.onsetMs ?? track.startMs;
    const end = track.offsetMs ?? track.endMs;
    const milliseconds = track.durationMs ?? track.actualMs ?? (Number.isFinite(begin) && Number.isFinite(end) ? end - begin : undefined);
    if (Number.isFinite(milliseconds) && milliseconds >= 0) return { milliseconds, source: 'phase' };
  }
  return { milliseconds: 0, source: 'missing' };
}

function element(tag, text, style = '') {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  node.style.cssText = style;
  return node;
}

export function openReplay(trial, { toast = () => {} } = {}) {
  const unavailable = message => { toast(message); return { close() {} }; };
  const seed = trial?.seed ?? trial?.motionSeed;
  if (!Number.isSafeInteger(seed)) return unavailable('这条旧记录没有保存运动种子，无法还原轨迹。');
  if (!ids(trial.targets) || !trial.targets.length || !Number.isFinite(trial.speed) || trial.speed < 0.1 || trial.speed > 4) {
    return unavailable('这条记录缺少有效的目标或速度，无法回放。');
  }
  if (trial.motionModelVersion && trial.motionModelVersion !== 'elastic-3d-v1') {
    return unavailable('这条记录使用其他运动模型，当前版本无法准确回放。');
  }
  const duration = replayDuration(trial);
  if (duration.milliseconds > 60000) return unavailable('这条记录的运动时长超出当前回放支持范围。');
  const targets = trial.targets.slice();
  const hasAnswers = ids(trial.selected);
  const selected = hasAnswers ? trial.selected.slice() : [];
  const knownDuration = duration.source !== 'missing';
  const dialog = element('dialog', undefined, 'width:min(1000px,calc(100vw - 24px));max-width:1000px;max-height:calc(100dvh - 24px);box-sizing:border-box;padding:22px;margin:auto;border:1px solid rgba(255,255,255,.8);border-radius:28px;overflow:auto;background:rgba(255,255,255,.82);color:#1c2836;box-shadow:0 24px 60px rgba(70,110,140,.18), inset 0 1px 0 #fff;backdrop-filter:blur(18px);');
  dialog.dataset.replayDialog = '';
  dialog.setAttribute('aria-labelledby', 'replay-title');
  const header = element('div', undefined, 'display:flex;justify-content:space-between;align-items:center;gap:12px;');
  const title = element('h2', '种子回放', 'font:500 21px/1.5 system-ui,sans-serif;margin:0;');
  title.id = 'replay-title';
  const dismiss = element('button', '关闭', 'min-height:44px;padding:8px 14px;border:1px solid rgba(255,255,255,.8);border-radius:999px;background:rgba(255,255,255,.7);color:#1c2836;font:14px system-ui,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 #fff;');
  dismiss.type = 'button';
  dismiss.dataset.replayClose = '';
  header.append(title, dismiss);
  const description = element('p', '按当前窗口尺寸重建已保存的运动轨迹，仅供回看，不计入成绩。', 'font:14px/1.7 system-ui,sans-serif;color:#3d4e60;margin:9px 0;');
  const metadata = element('p', undefined, 'font:13px/1.7 system-ui,sans-serif;color:#4d6072;margin:0 0 12px;');
  metadata.dataset.replayMetadata = '';
  metadata.textContent = `种子 ${seed} · 相对速度 ${trial.speed.toFixed(3)} · ${knownDuration ? `保存${duration.source === 'simulation' ? '模拟' : '阶段'}时长 ${(duration.milliseconds / 1000).toFixed(3)} 秒` : '运动时长缺失'}`;
  const arena = element('div', undefined, 'position:relative;width:100%;height:clamp(230px,44dvh,470px);background:#071018;border:1px solid rgba(255,255,255,.55);border-radius:22px;overflow:hidden;box-sizing:border-box;box-shadow:inset 0 0 0 1px rgba(20,40,60,.35);');
  arena.dataset.replayArena = '';
  const status = element('p', '识别目标。黄色球为这条记录中保存的目标。', 'font:14px/1.7 system-ui,sans-serif;color:#1c2836;margin:11px 0;min-height:24px;');
  status.setAttribute('role', 'status');
  status.dataset.replayStatus = '';
  const controls = element('div', undefined, 'display:flex;flex-wrap:wrap;gap:9px;');
  const buttons = [];
  function button(text, action) {
    const node = element('button', text, 'min-height:44px;padding:9px 16px;border:1px solid rgba(255,255,255,.75);border-radius:999px;background:linear-gradient(180deg,rgba(255,255,255,.7),rgba(214,236,242,.55));color:#163042;font:500 14px system-ui,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 #fff, 0 6px 16px rgba(80,120,150,.12);');
    node.type = 'button';
    node.dataset.replayAction = action;
    controls.appendChild(node);
    buttons.push(node);
    return node;
  }
  const play = button('回放运动', 'play');
  const endpoint = button('查看终点', 'endpoint');
  const answers = button('查看原答案', 'answers');
  play.disabled = endpoint.disabled = !knownDuration;
  answers.disabled = !knownDuration || !hasAnswers;
  const notes = [];
  if (!knownDuration) notes.push('记录没有实际模拟时长或追踪阶段时间，只能显示已知起点，运动与终点按钮已停用。');
  else if (duration.source === 'phase') notes.push('缺少模拟时长，使用已存追踪阶段时长重建，无法确认与当时的逐帧模拟终点完全一致。');
  if (!hasAnswers) notes.push('这条记录未保存原选择，不能展示原答案。');
  notes.push(`保存的目标编号：${targets.map(id => id + 1).join('、')}。${hasAnswers ? `保存的选择：${selected.length ? selected.map(id => id + 1).join('、') : '无'}。` : ''}`);
  const details = element('p', notes.join(' '), 'font:13px/1.8 system-ui,sans-serif;color:#3d4e60;margin:13px 0 0;overflow-wrap:anywhere;');
  dialog.append(header, description, metadata, arena, status, controls, details);
  document.body.appendChild(dialog);
  let engine;
  let closed = false;
  let playing = false;

  function close() {
    if (closed) return;
    closed = true;
    playing = false;
    engine?.destroy();
    window.removeEventListener('pagehide', close);
    document.removeEventListener('visibilitychange', visibility);
    dialog.removeEventListener('close', close);
    dialog.removeEventListener('cancel', cancel);
    dialog.removeEventListener('keydown', isolateKeys);
    dismiss.removeEventListener('click', close);
    play.removeEventListener('click', playMotion);
    endpoint.removeEventListener('click', showEndpoint);
    answers.removeEventListener('click', showAnswers);
    if (dialog.open) dialog.close();
    dialog.remove();
  }
  function cancel(event) { event.preventDefault(); close(); }
  function isolateKeys(event) { event.stopPropagation(); }
  function visibility() {
    if (!document.hidden || !playing) return;
    playing = false;
    engine.stop();
    status.textContent = '回放已暂停。点击“回放运动”可从起点重新播放。';
  }
  function reset() {
    playing = false;
    engine.stop();
    engine.newTrial({ seed, targets, speed: trial.speed });
  }
  function exactEndpoint(phase = 'recall') {
    if (closed || !engine || !knownDuration) return;
    reset();
    engine.setStage({ phase: 'track', selected: [] });
    engine.step(duration.milliseconds / 1000);
    engine.setStage({ phase, targets, selected });
    engine.stop();
    status.textContent = phase === 'feedback'
      ? '原答案。绿色为选中的目标，琥珀色为漏选目标，红色为误选。'
      : `已到保存${duration.source === 'simulation' ? '模拟' : '阶段'}时长的终点。亮蓝色边框为保存的选择。`;
  }
  function playMotion() {
    if (closed || !engine || !knownDuration) return;
    reset();
    engine.setStage({ phase: 'track', selected: [] });
    playing = true;
    status.textContent = '正在回放已保存的运动，不产生新的答题或成绩记录。';
    engine.start();
  }
  function showEndpoint() { exactEndpoint('recall'); }
  function showAnswers() { if (hasAnswers) exactEndpoint('feedback'); }
  dismiss.addEventListener('click', close);
  play.addEventListener('click', playMotion);
  endpoint.addEventListener('click', showEndpoint);
  answers.addEventListener('click', showAnswers);
  dialog.addEventListener('keydown', isolateKeys);
  dialog.addEventListener('cancel', cancel);
  dialog.addEventListener('close', close);
  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', visibility);
  try {
    dialog.showModal();
    engine = new TrackingEngine(arena, {
      onFrame(frame) {
        if (playing && frame.phase === 'track' && frame.simulationMs + 0.00001 >= duration.milliseconds) exactEndpoint('recall');
      },
      onError(error) {
        playing = false;
        for (const control of buttons) control.disabled = true;
        status.textContent = '回放画面已中断，请关闭后重试。';
        toast(error.message);
      }
    });
    engine.newTrial({ seed, targets, speed: trial.speed });
    engine.stop();
  } catch (error) {
    close();
    toast('无法打开回放。' + error.message);
  }
  return { close };
}
