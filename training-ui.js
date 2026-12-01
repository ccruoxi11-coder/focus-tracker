import { TrackingEngine } from './engine.js?v=10';
import { SessionRunner, REASONS } from './session.js?v=12';
import { makeId, normalizeSettings } from './model.js?v=12';
import { makeProtocol } from './protocol.js?v=12';
import { summarizeFrames } from './presentation.js?v=10';
import { startTour, destroyTour } from './tour.js?v=10';

const screenProfile = () => ({ width: screen.width, height: screen.height, pixelRatio: devicePixelRatio || 1 });
const sameScreen = calibration => calibration && JSON.stringify(calibration.screenProfile) === JSON.stringify(screenProfile());
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export class TrainingView {
  constructor({ container, data, heading, steps, onSavePreferences, onCheckpoint, onFinished, onQuit, toast }) {
    this.container = container;
    this.data = data;
    this.onSavePreferences = onSavePreferences;
    this.onCheckpoint = onCheckpoint;
    this.onFinished = onFinished;
    this.onQuit = onQuit;
    this.toast = toast;
    this.runner = null;
    this.error = '';
    this.pauseReason = '';
    this.destroyed = false;
    this.starting = false;
    this.demoRunning = false;
    this.demoToken = null;
    this.demoTimer = 0;
    this.render(heading, steps);
  }

  get active() { return this.runner && !this.runner.finished; }
  get $() { return selector => this.container.querySelector(selector); }
  get mode() { return this.$('#training-mode').value; }

  render(heading, steps) {
    const settings = this.data.settings;
    this.container.innerHTML = heading('Track the targets.', 'Choose practice or a controlled session, then start.', `<button class="button ghost small" data-action="guide">Method</button>`) + `
      <div class="mode-row"><div class="setting-field"><label for="training-mode">Mode</label><select id="training-mode"><option value="practice">Practice</option><option value="assessment">Controlled session</option></select></div><div class="landing-actions"><button class="button ghost small" type="button" id="tour-button">Show guide</button><button class="button ghost small" type="button" id="demo-button">Preview the 3 phases</button></div><p id="mode-description"></p><p id="session-preview"></p></div>
      <div class="training-layout"><div id="training-surface" data-phase="idle">
        <section class="arena-card" id="arena-card"><div class="arena-top"><strong id="speed-label">Speed ${settings.speed.toFixed(2)}</strong><span id="round-label">Ready</span><div class="arena-controls"><button id="pause-button" disabled>Pause</button><button id="fullscreen-button">Full screen</button><button id="quit-button" disabled aria-label="Stop and keep the record">Stop</button></div></div>
          <div class="arena" id="arena" tabindex="0" aria-label="Tracking arena. Use the number keys to select and Enter to confirm."><div class="arena-message" id="arena-message"><div class="arena-symbol">◎</div><h2>Ready to track?</h2><p id="start-description">Remember the lit targets, follow them, then select them.</p></div></div>
          <div class="arena-hint"><strong id="phase-label" aria-live="polite">Choose the setup, then start</strong><span id="next-action"></span><div class="phase-steps"><span data-phase="identify">Identify</span><span data-phase="track">Track</span><span data-phase="recall">Select</span></div></div><div class="trial-progress" id="trial-progress"></div>
        </section>
        <div class="training-answer-dock"><div class="training-answer-start"><p>Ready when you are.</p><button class="button" id="start-button">Start practice</button></div><div class="training-answer-select">
        <div class="selection-row" aria-label="Ball numbers">${Array.from({ length: 8 }, (_, id) => `<button class="number-button" data-ball="${id}" disabled aria-label="Select ball ${id + 1}" aria-pressed="false">${id + 1}</button>`).join('')}</div>
        <div class="recall-actions"><p id="selection-label">When they stop, click a ball, a number, or press keys 1–8.</p><button class="button" id="submit-button" disabled>Confirm <span id="selection-count">0 / ${settings.targets}</span></button></div>
        </div></div><p id="training-save-status" class="caption" role="status">Each round is saved in this browser.</p>
      </div>
      <aside class="panel settings-panel"><div class="settings-title"><h3>Session settings</h3><p class="caption" id="settings-summary">8 balls · screen perspective</p></div>
        <div class="setting-field"><label for="targets">Targets</label><select id="targets"><option value="2">2 · easier</option><option value="3">3 · harder</option><option value="4">4 · standard</option></select></div>
        <div class="setting-field"><label for="trials">Length</label><select id="trials"><option value="20">20 valid rounds</option><option value="5">5-round trial</option></select></div>
        <div class="setting-field"><label for="trackingSeconds">Tracking time</label><select id="trackingSeconds"><option value="5">5 seconds</option><option value="8">8 seconds · standard</option><option value="12">12 seconds</option></select></div>
        <div class="setting-field"><label for="speed">Starting speed</label><input id="speed" type="number" min="0.1" max="4" step="0.1" value="${settings.speed}"></div>
        <button class="button secondary wide" id="save-settings">Apply setup</button>
        <div class="calibration-status"><h3>Display and distance</h3><p class="caption" id="calibration-status"></p><button class="button secondary wide" id="open-calibration">Calibrate the display</button></div>
        <label class="check-label" id="distance-check-row" hidden><input type="checkbox" id="distance-confirm">My posture and viewing distance match the calibration.</label>
        <hr><h3>An interruption restarts this round</h3><p class="caption">Pausing, leaving the page or a stalled frame excludes the current unanswered round. Resume to retry at the same speed.</p><p class="caption" id="assessment-note"></p>
      </aside></div><div id="training-error" role="alert"></div>
      <dialog id="calibration-dialog" class="calibration-dialog"><h2>Calibrate the display</h2><p>Hold a card against the screen and match the outline to its short edge, or measure 53.98 mm.</p><div class="calibration-reference-wrap"><div id="calibration-reference" aria-hidden="true"><span>53.98 mm</span></div></div>
        <div class="setting-field"><label for="reference-px">Outline width <output id="reference-value">200</output> px</label><input id="reference-px" type="range" min="100" max="${Math.max(250, Math.min(400, innerWidth - 100))}" step="1" value="200"></div>
        <div class="setting-field"><label for="viewing-distance">Eye-to-screen distance, cm</label><input id="viewing-distance" type="number" min="20" max="150" step="1" value="${this.data.calibration?.viewingDistanceCm || 50}"></div>
        <p class="caption">You enter the distance. Keep the same position during training.</p><div class="dialog-actions"><button class="button secondary" id="cancel-calibration">Cancel</button><button class="button" id="save-calibration">Save calibration</button></div></dialog>`;
    for (const key of ['targets', 'trials', 'trackingSeconds']) this.$('#' + key).value = settings[key];
    this.$('#training-mode').value = this.data.trainingMode === 'assessment' ? 'assessment' : 'practice';
    try {
      this.engine = new TrackingEngine(this.$('#arena'), {
        onSelection: id => this.runner?.select(id, 'canvas'),
        onFrame: frame => this.runner?.frame(frame),
        onGeometryChange: () => this.geometryChanged(),
        onError: error => this.renderError(error)
      });
    } catch (error) { this.renderError(error); }
    this.$('#start-button').addEventListener('click', () => this.start());
    this.$('#tour-button').addEventListener('click', () => startTour({ force: true }));
    this.$('#demo-button').addEventListener('click', () => this.playDemo());
    this.$('#calibration-dialog').addEventListener('close', () => this.$('#open-calibration')?.focus());
    this.$('#training-mode').addEventListener('change', () => this.modeChanged());
    for (const key of ['targets', 'trials', 'trackingSeconds', 'speed']) this.$('#' + key).addEventListener('change', () => this.updateIdle());
    this.$('#save-settings').addEventListener('click', () => this.savePreferences());
    this.$('#pause-button').addEventListener('click', () => this.runner?.paused ? this.resume() : this.pause());
    this.$('#quit-button').addEventListener('click', () => this.onQuit());
    this.$('#submit-button').addEventListener('click', () => this.runner?.submit());
    this.container.querySelectorAll('[data-ball]').forEach(button => button.addEventListener('click', () => this.runner?.select(Number(button.dataset.ball))));
    this.$('#fullscreen-button').addEventListener('click', async () => {
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await this.$('#training-surface').requestFullscreen(); }
      catch { this.toast('Full screen is unavailable. You can continue in this window.'); }
    });
    this.$('#open-calibration').addEventListener('click', () => { this.$('#calibration-dialog').showModal(); this.updateReference(); });
    this.$('#reference-px').addEventListener('input', () => this.updateReference());
    this.$('#cancel-calibration').addEventListener('click', () => this.$('#calibration-dialog').close());
    this.$('#save-calibration').addEventListener('click', () => this.saveCalibration());
    this.resizeListener = () => { this.geometryChanged(); if (!this.active) this.updateCalibration(); };
    this.hiddenListener = () => { if (document.hidden) this.pause('hidden'); };
    this.blurListener = () => this.pause('focus_lost');
    window.addEventListener('resize', this.resizeListener);
    window.addEventListener('blur', this.blurListener);
    document.addEventListener('visibilitychange', this.hiddenListener);
    this.modeChanged();
    let force = false;
    try { force = sessionStorage.getItem('focus-lab.tour-now') === '1'; sessionStorage.removeItem('focus-lab.tour-now'); } catch { /* first-run state stays in this page */ }
    requestAnimationFrame(() => { if (!this.destroyed && !this.active) startTour({ force }); });
  }

  modeChanged() {
    const assessment = this.mode === 'assessment';
    if (assessment) {
      if (!this.$('#trials option[value="60"]')) this.$('#trials').add(new Option('30–60 valid rounds', '60'));
      this.$('#trials').value = '60';
      this.$('#targets').value = '4';
      this.$('#trackingSeconds').value = '8';
      this.$('#speed').value = '0.8';
    } else {
      this.$('#trials option[value="60"]')?.remove();
      for (const key of ['targets', 'trials', 'trackingSeconds', 'speed']) this.$('#' + key).value = this.data.settings[key];
    }
    this.container.querySelectorAll('#targets,#trials,#trackingSeconds,#speed,#save-settings').forEach(element => { element.disabled = assessment; });
    this.$('#distance-check-row').hidden = !assessment;
    this.$('#mode-description').textContent = assessment ? '4 targets and 8 seconds of tracking. About 30–60 valid rounds. The threshold stays empty if the rules are not met.' : 'Choose the difficulty. A full standard practice counts toward the 90-day plan.';
    this.$('#assessment-note').textContent = assessment ? 'This experimental protocol needs sufficient valid rounds and reversals. If the speed repeatedly reaches a limit, the threshold stays empty.' : 'The practice speed index uses valid rounds. Sessions with changed display conditions are excluded from comparable trends.';
    this.updateIdle();
    this.updateCalibration();
  }

  updateIdle() {
    const assessment = this.mode === 'assessment';
    const count = Number(this.$('#trials').value);
    this.$('#selection-count').textContent = '0 / ' + (assessment ? 4 : this.$('#targets').value);
    this.$('#speed-label').textContent = 'Speed ' + Number(this.$('#speed').value).toFixed(2);
    this.$('#start-button').textContent = assessment ? 'Start controlled session' : count === 5 ? 'Start 5-round trial' : 'Start standard practice';
    this.$('#round-label').textContent = assessment ? '30–60 valid rounds' : 'Ready';
    const minutes = assessment ? 'About 9–18 minutes, depending on how many valid rounds are needed.' : `About ${Math.max(1, Math.round(count * (2.5 + Number(this.$('#trackingSeconds').value) + 8) / 60))} min.`;
    this.$('#session-preview').textContent = `${assessment ? '4 targets · controlled session' : `${this.$('#targets').value} targets · ${count} rounds`} · ${minutes}${assessment ? ' Calibrate and confirm the distance first.' : ' This is saved on this browser.'}`;
    this.$('#next-action').textContent = 'Next: confirm this setup, then start.';
    this.$('#settings-summary').textContent = assessment ? '4 targets · 2 s to identify · 8 s to track' : '8 spheres · perspective view';
    this.$('#trial-progress').innerHTML = Array.from({ length: assessment ? 30 : count }, () => '<i class="trial-dot"></i>').join('');
    if (this.error) this.$('#start-button').disabled = true;
  }

  updateReference() {
    const value = Number(this.$('#reference-px').value);
    this.$('#reference-value').textContent = value;
    this.$('#calibration-reference').style.width = value + 'px';
    this.$('#calibration-reference').style.height = value * 85.6 / 53.98 + 'px';
  }

  updateCalibration() {
    const calibration = this.data.calibration;
    this.$('#calibration-status').textContent = sameScreen(calibration)
      ? `Calibrated · ${calibration.viewingDistanceCm} cm viewing distance · keep your screen and zoom unchanged`
      : calibration ? 'Screen or zoom changed. Calibrate again.' : 'No calibration yet. Practice can start now. A controlled session requires calibration.';
  }

  async saveCalibration() {
    try {
      const referencePx = Number(this.$('#reference-px').value);
      const distance = Number(this.$('#viewing-distance').value);
      if (!Number.isFinite(distance) || distance < 20 || distance > 150) throw new Error('Enter a viewing distance between 20 and 150 cm.');
      const calibration = { id: makeId(), createdAt: new Date().toISOString(), method: 'physical-card-and-reported-distance', referenceMm: 53.98, referencePx, pxPerMm: referencePx / 53.98, viewingDistanceCm: distance, screenProfile: screenProfile() };
      await this.onSavePreferences({ calibration });
      if (this.destroyed) return;
      this.data.calibration = calibration;
      this.$('#distance-confirm').checked = false;
      this.$('#calibration-dialog').close();
      this.updateCalibration();
      this.toast('Display calibration saved');
    } catch (error) { this.toast(error.message); }
  }

  settings() {
    return normalizeSettings(Object.fromEntries(['targets', 'trials', 'speed', 'trackingSeconds'].map(key => [key, Number(this.$('#' + key).value)])));
  }

  async savePreferences() {
    try { const settings = this.settings(); await this.onSavePreferences({ settings, trainingMode: this.mode }); this.data.settings = settings; this.toast('Practice settings saved'); }
    catch (error) { this.toast(error.message); }
  }

  async preflight() {
    const intervals = [];
    await new Promise(resolve => {
      let previous = null;
      const sample = time => {
        if (this.destroyed) return resolve();
        if (previous !== null) intervals.push(time - previous);
        previous = time;
        if (intervals.length >= 30) resolve();
        else this.preflightFrame = requestAnimationFrame(sample);
      };
      this.preflightFrame = requestAnimationFrame(sample);
    });
    return summarizeFrames(intervals);
  }

  async start() {
    if (this.active || this.starting || !this.engine || this.error) return;
    if (this.demoRunning) {
      this.demoToken = null;
      clearTimeout(this.demoTimer);
      this.demoRunning = false;
      this.engine.stop();
      document.body.classList.remove('is-tracking');
    }
    try {
      const mode = this.mode;
      const assessment = mode === 'assessment';
      if (assessment && !sameScreen(this.data.calibration)) throw new Error('Calibrate this display before starting.');
      if (assessment && !this.$('#distance-confirm').checked) throw new Error('Confirm that your posture and viewing distance match your calibration.');
      const settings = assessment ? this.data.settings : this.settings();
      this.starting = true;
      this.container.querySelectorAll('.settings-panel input,.settings-panel select,.settings-panel button,#training-mode').forEach(element => { element.disabled = true; });
      this.$('#start-button').disabled = true;
      this.$('#start-button').setAttribute('aria-busy', 'true');
      this.$('#start-button').textContent = 'Preparing session…';
      this.$('#demo-button').disabled = true;
      try { await this.onSavePreferences({ trainingMode: this.mode, ...(assessment ? {} : { settings }) }); }
      catch (error) { this.toast('Setup was not saved. ' + error.message); }
      if (this.destroyed) return;
      if (!assessment) this.data.settings = settings;
      this.$('#start-button').textContent = 'Checking the display…';
      if (matchMedia('(max-width: 760px)').matches) this.$('#arena-card').scrollIntoView({ block: 'start', behavior: 'instant' });
      const preflight = await this.preflight();
      if (this.destroyed) return;
      if (mode !== this.mode || document.hidden) throw new Error('The starting conditions changed. Start again.');
      if (assessment && (!sameScreen(this.data.calibration) || !this.$('#distance-confirm').checked)) throw new Error('Confirm the current display calibration and viewing distance again.');
      const protocol = makeProtocol(mode, settings);
      if (preflight.observedFps < protocol.quality.minTrackingFps || preflight.maxGapMs > protocol.quality.maxFrameGapMs) throw new Error('The frame rate is unstable. Close background applications and try again.');
      const geometry = this.engine.getGeometry();
      const environment = { screen: screenProfile(), viewport: { width: innerWidth, height: innerHeight }, geometry, geometrySignature: geometry.signature, preflight, input: navigator.maxTouchPoints ? 'touch-capable' : 'pointer-keyboard', browser: navigator.userAgent };
      const calibration = sameScreen(this.data.calibration) ? this.data.calibration : null;
      if (calibration) environment.horizontalAngleEstimateDeg = 2 * Math.atan((geometry.width / calibration.pxPerMm) / (2 * calibration.viewingDistanceCm * 10)) * 180 / Math.PI;
      this.runner = new SessionRunner({ mode, settings, environment, calibration,
        onStage: stage => {
          if (stage.newTrial) {
            stage.trial.geometrySignature = this.engine.getGeometry().signature;
            this.engine.newTrial({ targets: stage.trial.targets, speed: stage.trial.speed, seed: stage.trial.seed });
          } else this.engine.setStage({ phase: stage.phase, targets: stage.trial.targets, selected: stage.trial.selected, speed: stage.trial.speed });
        },
        onChange: state => this.update(state),
        onPause: detail => this.showPause(detail),
        onCheckpoint: record => this.saveCheckpoint(record),
        onFinish: record => { this.engine.stop(); this.onFinished(record); }
      });
      this.container.querySelectorAll('.settings-panel input,.settings-panel select,.settings-panel button,#training-mode').forEach(element => { element.disabled = true; });
      this.$('#pause-button').disabled = false;
      this.$('#tour-button').disabled = true;
      this.$('#quit-button').disabled = false;
      this.$('#fullscreen-button').disabled = assessment;
      this.$('#arena-message').hidden = true;
      this.container.querySelector('.training-layout')?.classList.add('is-live');
      document.body.classList.add('is-tracking');
      this.runner.start();
      this.engine.start();
    } catch (error) {
      this.toast(error.message);
      if (!this.destroyed) {
        this.container.querySelectorAll('.settings-panel input,.settings-panel select,.settings-panel button,#training-mode').forEach(element => { element.disabled = false; });
        this.$('#quit-button').disabled = !this.active;
        this.$('#start-button').disabled = false;
        this.$('#start-button').removeAttribute('aria-busy');
        this.$('#demo-button').disabled = false;
        this.$('#tour-button').disabled = false;
        this.container.querySelector('.training-layout')?.classList.remove('is-live');
        document.body.classList.remove('is-tracking');
        this.modeChanged();
      }
    }
    finally { this.starting = false; if (!this.active) this.$('#start-button')?.removeAttribute('aria-busy'); }
  }

  async saveCheckpoint(record) {
    try {
      await this.onCheckpoint(record);
      if (this.destroyed || this.runner?.finished) return;
      this.$('#training-save-status').textContent = 'This round is saved in the current browser.';
    } catch (error) {
      if (this.destroyed || this.runner?.finished) return;
      const message = 'Progress could not be saved. ' + error.message;
      if (this.$('#training-save-status').textContent !== message) this.toast(message);
      this.$('#training-save-status').textContent = message;
    }
  }

  update(state) {
    if (this.destroyed) return;
    const surface = this.$('#training-surface');
    const phase = state.paused ? 'paused' : state.phase;
    if (surface.dataset.phase !== phase) surface.dataset.phase = phase;
    const trial = state.current;
    const count = state.protocol.settings.targets;
    this.$('#speed-label').textContent = 'Speed ' + (trial?.speed || state.speed).toFixed(2);
    this.$('#round-label').textContent = state.mode === 'assessment' ? `Valid ${state.validCount} / 30–60` : `Valid ${state.validCount} / ${state.protocol.settings.trials}`;
    const remain = state.elapsedMs !== undefined ? ` · ${Math.max(0, Math.ceil((state.protocol.trackingMs - state.elapsedMs) / 1000))}s` : '';
    const text = { identify: `Remember ${count} lit targets`, track: 'Keep tracking' + remain, recall: `Select the original ${count}`, feedback: trial?.correct ? 'All correct · next round faster' : `${trial?.hits} / ${count} found · next round slower` };
    const next = { identify: 'Next: remember the lit targets.', track: 'Next: follow them by motion alone.', recall: 'Next: select the full set, then confirm.', feedback: 'Next: read the feedback, then wait.' };
    this.$('#phase-label').textContent = state.paused ? 'Paused · this unanswered round will restart' : text[state.phase] || 'Ready';
    this.$('#next-action').textContent = state.paused ? 'Resume to retry this round at the same speed. Completed rounds are saved.' : next[state.phase] || '';
    this.container.querySelectorAll('[data-phase]').forEach(element => element.classList.toggle('current', element.dataset.phase === state.phase && !state.paused));
    const canSelect = state.phase === 'recall' && state.phaseStartedAt !== null && !state.paused;
    this.container.querySelectorAll('[data-ball]').forEach(button => {
      const selected = trial?.selected.includes(Number(button.dataset.ball)) || false;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = !canSelect;
    });
    const key = (trial?.selected || []).join(',');
    if (key !== this.selectionKey) { this.selectionKey = key; this.engine.setSelection(trial?.selected || []); }
    this.$('#selection-count').textContent = `${trial?.selected.length || 0} / ${count}`;
    this.$('#submit-button').disabled = !canSelect || trial.selected.length !== count;
    this.$('#submit-button').setAttribute('aria-busy', 'false');
    this.$('#selection-label').textContent = state.invalidCount ? `Interrupted rounds excluded: ${state.invalidCount}. During recall, select ${count} targets.` : 'Tap a sphere or number, or use the number keys. Press Enter to confirm.';
    const valid = this.runner.validTrials;
    const total = state.mode === 'assessment' ? Math.max(30, Math.min(60, valid.length + 1)) : state.protocol.settings.trials;
    this.$('#trial-progress').innerHTML = Array.from({ length: total }, (_, id) => `<i class="trial-dot ${valid[id] ? valid[id].correct ? 'correct' : 'wrong' : id === valid.length ? 'current' : ''}"></i>`).join('');
  }

  pause(reason = 'manual_pause') { this.runner?.pause(reason); }

  showPause({ reason, restartTrial }) {
    this.pauseReason = reason;
    this.engine.stop();
    this.$('#pause-button').textContent = 'Resume';
    const overlay = this.$('#arena-message');
    overlay.hidden = false;
    overlay.innerHTML = `<div class="arena-symbol">Ⅱ</div><h2>${reason === 'webgl_lost' ? '3D display interrupted' : 'Paused.'}</h2><p>${escape(REASONS[reason] || reason)}. ${restartTrial ? 'This unanswered round is excluded. Resume to retry it at the same speed.' : 'The answer is kept. Continue moves to the next round.'}</p><button class="button" id="resume-button" ${this.error ? 'disabled' : ''}>Continue</button>`;
    this.$('#resume-button').addEventListener('click', () => this.resume());
  }

  resume() {
    if (!this.active || !this.runner.paused || this.error || document.hidden) return;
    if (this.mode === 'assessment' && this.runner.record.quality.comparable === false) {
      this.toast('Display conditions changed. End and save this session, then start a new controlled session.');
      return;
    }
    this.$('#arena-message').hidden = true;
    this.$('#pause-button').textContent = 'Pause';
    this.runner.resume();
    this.engine.start();
  }

  geometryChanged() {
    if (!this.engine || !this.active) return;
    const geometry = this.engine.getGeometry();
    const displayChanged = JSON.stringify(screenProfile()) !== JSON.stringify(this.runner.record.environment.screen);
    if (geometry.signature !== this.runner.record.geometrySignature || displayChanged) this.runner.markConditionsChanged(displayChanged ? 'display_changed' : 'geometry_changed');
  }

  renderError(error) {
    this.error = error.message;
    if (this.active) this.runner.pause('webgl_lost');
    this.$('#training-error').innerHTML = `<div class="notice error">The 3D view is unavailable. ${escape(error.message)} End this session and reload the page.</div>`;
    this.$('#start-button')?.setAttribute('disabled', '');
    if (this.active) this.$('#pause-button').disabled = true;
  }

  finish() { this.runner?.finish(false); }

  keydown(event) {
    if (!this.active || event.target.matches('input,textarea,select') || document.querySelector('dialog[open]')) return;
    if (event.key === 'Enter' && event.target.closest('button')) return;
    if (/^[1-8]$/.test(event.key)) {
      event.preventDefault();
      if (this.runner.select(Number(event.key) - 1, 'keyboard')) this.$('#arena').focus({ preventScroll: true });
    }
    else if (event.key === 'Enter') { event.preventDefault(); this.runner.submit('keyboard'); }
    else if (event.code === 'Space') { event.preventDefault(); this.runner.paused ? this.resume() : this.pause(); }
  }

  wait(ms) {
    return new Promise(resolve => { this.demoTimer = setTimeout(resolve, ms); });
  }

  async playDemo() {
    if (this.active || this.starting || this.demoRunning || !this.engine || this.error) return;
    const token = {};
    this.demoToken = token;
    this.demoRunning = true;
    document.body.classList.add('is-tracking');
    const button = this.$('#demo-button');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    if (matchMedia('(max-width: 760px)').matches) this.$('#arena-card').scrollIntoView({ block: 'start', behavior: 'instant' });
    const overlay = this.$('#arena-message');
    overlay.hidden = true;
    const targets = [0, 3, 5];
    const alive = () => !this.destroyed && this.demoToken === token && !this.active;
    try {
      this.engine.newTrial({ targets, speed: 0.6, seed: 11 });
      this.engine.start();
      this.$('#phase-label').textContent = 'Preview · identify';
      this.$('#next-action').textContent = 'This preview is not saved to scores, history, or the plan.';
      await this.wait(1400);
      if (!alive()) return;
      this.engine.setStage({ phase: 'track', targets, selected: [], speed: 0.6 });
      this.$('#phase-label').textContent = 'Preview · track';
      await this.wait(1600);
      if (!alive()) return;
      this.engine.stop();
      this.engine.setStage({ phase: 'recall', targets, selected: [0], speed: 0.6 });
      this.$('#phase-label').textContent = 'Preview · select';
      await this.wait(900);
      if (!alive()) return;
      this.engine.setStage({ phase: 'feedback', targets, selected: [0, 3], speed: 0.6 });
      await this.wait(800);
    } catch (error) {
      this.toast(error.message);
    } finally {
      if (this.destroyed || this.active || this.demoToken !== token) return;
      this.demoToken = null;
      this.demoRunning = false;
      document.body.classList.remove('is-tracking');
      try {
        this.engine.stop();
        this.engine.setStage({ phase: 'idle', targets: [], selected: [], speed: 0.6 });
      } catch { /* the preview frame can stay until the next real trial */ }
      overlay.hidden = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
      this.updateIdle();
    }
  }

  destroy() {
    this.destroyed = true;
    this.demoToken = null;
    clearTimeout(this.demoTimer);
    destroyTour();
    document.body.classList.remove('is-tracking');
    if (this.preflightFrame) cancelAnimationFrame(this.preflightFrame);
    this.engine?.destroy();
    window.removeEventListener('resize', this.resizeListener);
    window.removeEventListener('blur', this.blurListener);
    document.removeEventListener('visibilitychange', this.hiddenListener);
  }
}
