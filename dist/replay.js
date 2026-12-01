import { TrackingEngine } from './engine.js?v=10';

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
  if (!Number.isSafeInteger(seed)) return unavailable('This earlier record has no motion seed, so its trajectory cannot be replayed.');
  if (!ids(trial.targets) || !trial.targets.length || !Number.isFinite(trial.speed) || trial.speed < 0.1 || trial.speed > 4) {
    return unavailable('The saved targets or speed are missing or invalid.');
  }
  if (trial.motionModelVersion && trial.motionModelVersion !== 'elastic-3d-v1') {
    return unavailable('This record uses a different motion model and cannot be replayed accurately.');
  }
  const duration = replayDuration(trial);
  if (duration.milliseconds > 60000) return unavailable('The saved motion duration exceeds the replay limit.');
  const targets = trial.targets.slice();
  const hasAnswers = ids(trial.selected);
  const selected = hasAnswers ? trial.selected.slice() : [];
  const knownDuration = duration.source !== 'missing';
  const dialog = element('dialog', undefined, 'width:min(1000px,calc(100vw - 24px));max-width:1000px;max-height:calc(100dvh - 24px);box-sizing:border-box;padding:22px;margin:auto;border:1px solid rgba(103,169,230,.52);border-radius:28px;overflow:auto;background:#101f35;color:#f3f8ff;box-shadow:0 24px 60px rgba(70,110,140,.18), inset 0 1px 0 #6387ad;backdrop-filter:blur(18px);');
  dialog.dataset.replayDialog = '';
  dialog.setAttribute('aria-labelledby', 'replay-title');
  const header = element('div', undefined, 'display:flex;justify-content:space-between;align-items:center;gap:12px;');
  const title = element('h2', 'Trajectory replay', 'font:500 21px/1.5 system-ui,sans-serif;margin:0;');
  title.id = 'replay-title';
  const dismiss = element('button', 'Close', 'min-height:44px;padding:6px 14px;border:1px solid #55799b;border-radius:999px;background:#1d3651;color:#f0f7ff;font:14px system-ui,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 #65839d;');
  dismiss.type = 'button';
  dismiss.dataset.replayClose = '';
  header.append(title, dismiss);
  const description = element('p', 'View the saved movement at your current window size. Replays do not affect your score.', 'font:14px/1.7 system-ui,sans-serif;color:#c1cede;margin:9px 0;');
  const metadata = element('p', undefined, 'font:13px/1.7 system-ui,sans-serif;color:#a9bdd5;margin:0 0 12px;');
  metadata.dataset.replayMetadata = '';
  metadata.textContent = `Seed ${seed} · relative speed ${trial.speed.toFixed(3)} · ${knownDuration ? `Saved ${duration.source === 'simulation' ? 'simulation' : 'phase'} duration ${(duration.milliseconds / 1000).toFixed(3)} s` : 'Motion duration unavailable'}`;
  const arena = element('div', undefined, 'position:relative;width:100%;height:clamp(230px,44dvh,470px);background:#071018;border:1px solid rgba(255,255,255,.55);border-radius:22px;overflow:hidden;box-sizing:border-box;box-shadow:inset 0 0 0 1px rgba(20,40,60,.35);');
  arena.dataset.replayArena = '';
  const status = element('p', 'Identify the targets. Yellow spheres mark the targets recorded for this round.', 'font:14px/1.7 system-ui,sans-serif;color:#e6f0fc;margin:11px 0;min-height:24px;');
  status.setAttribute('role', 'status');
  status.dataset.replayStatus = '';
  const controls = element('div', undefined, 'display:flex;flex-wrap:wrap;gap:9px;');
  const buttons = [];
  function button(text, action) {
    const node = element('button', text, 'min-height:44px;padding:9px 16px;border:1px solid #55799b;border-radius:999px;background:linear-gradient(180deg,#244360,#162c46);color:#f0f7ff;font:500 14px system-ui,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 #65839d, 0 6px 16px rgba(80,120,150,.12);');
    node.type = 'button';
    node.dataset.replayAction = action;
    controls.appendChild(node);
    buttons.push(node);
    return node;
  }
  const play = button('Replay motion', 'play');
  const endpoint = button('Show endpoint', 'endpoint');
  const answers = button('Show original answer', 'answers');
  play.disabled = endpoint.disabled = !knownDuration;
  answers.disabled = !knownDuration || !hasAnswers;
  const notes = [];
  if (!knownDuration) notes.push('Motion duration and phase timing are unavailable. Only the starting positions can be shown.');
  else if (duration.source === 'phase') notes.push('This replay uses the recorded tracking phase duration. Its endpoint may differ slightly from the original frame-by-frame simulation.');
  if (!hasAnswers) notes.push('The original selection was not saved.');
  notes.push(`Recorded target numbers: ${targets.map(id => id + 1).join(', ')}. ${hasAnswers ? `Recorded selection: ${selected.length ? selected.map(id => id + 1).join(', ') : 'none'}. ` : ''}`);
  const details = element('p', notes.join(' '), 'font:13px/1.8 system-ui,sans-serif;color:#c1cede;margin:13px 0 0;overflow-wrap:anywhere;');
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
    status.textContent = 'Replay paused. Choose Replay motion to start from the beginning.';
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
      ? 'Original answer. Green marks correctly selected targets, amber marks missed targets, and red marks incorrect selections.'
      : `End of the recorded ${duration.source === 'simulation' ? 'simulation' : 'phase'} duration. Blue outlines show the saved selection.`;
  }
  function playMotion() {
    if (closed || !engine || !knownDuration) return;
    reset();
    engine.setStage({ phase: 'track', selected: [] });
    playing = true;
    status.textContent = 'Replaying the saved trajectory. This playback does not create a new result.';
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
        status.textContent = 'The replay display was interrupted. Close it and try again.';
        toast(error.message);
      }
    });
    engine.newTrial({ seed, targets, speed: trial.speed });
    engine.stop();
  } catch (error) {
    close();
    toast('Unable to open replay. ' + error.message);
  }
  return { close };
}
