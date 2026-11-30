import { TrackingEngine } from './engine.js?v=2.0.0';
import { SessionRunner, REASONS } from './session.js?v=2.0.0';
import { makeId, normalizeSettings } from './model.js?v=2.0.0';
import { makeProtocol } from './protocol.js?v=2.0.0';
import { summarizeFrames } from './presentation.js?v=2.0.0';
import { getLocale } from './i18n.js?v=1';
import { startTour, destroyTour } from './tour.js?v=2';

const tx = (zh, en) => getLocale() === 'en' ? en : zh;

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
    this.container.innerHTML = heading(tx('把注意力，留给目标。', 'Keep attention on the targets.'), tx('先选择练习或测评，再开始一次专注。', 'Choose practice or a controlled session, then start.'), `<button class="button ghost small" data-action="guide">${tx('方法说明', 'Method')}</button>`) + `
      <div class="mode-row"><div class="setting-field"><label for="training-mode">${tx('训练方式', 'Mode')}</label><select id="training-mode"><option value="practice">${tx('日常练习', 'Practice')}</option><option value="assessment">${tx('受控测评 · 实验协议', 'Controlled session')}</option></select></div><div class="landing-actions"><button class="button ghost small" type="button" id="tour-button">${tx('查看引导', 'Show guide')}</button><button class="button ghost small" type="button" id="demo-button">${tx('演示三个阶段', 'Preview the 3 phases')}</button></div><p id="mode-description"></p><p id="session-preview"></p></div>
      <div class="training-layout"><div id="training-surface" data-phase="idle">
        <section class="arena-card" id="arena-card"><div class="arena-top"><strong id="speed-label">${tx('当前速度', 'Speed')} ${settings.speed.toFixed(2)}</strong><span id="round-label">${tx('准备开始', 'Ready')}</span><div class="arena-controls"><button id="pause-button" disabled>${tx('暂停', 'Pause')}</button><button id="fullscreen-button">${tx('全屏', 'Full screen')}</button><button id="quit-button" disabled aria-label="${tx('结束并保留记录', 'Stop and keep the record')}">${tx('结束', 'Stop')}</button></div></div>
          <div class="arena" id="arena" tabindex="0" aria-label="${tx('训练画面，数字键选择目标，回车确认', 'Training picture. Number keys select, Enter confirms.')}"><div class="arena-message" id="arena-message"><div class="arena-symbol">◎</div><h2>${tx('准备好追踪了吗？', 'Ready to track?')}</h2><p id="start-description">${tx('记住高亮目标，跟随它们移动，停下后再选出目标。', 'Remember the lit targets, follow them, then select them.')}</p></div></div>
          <div class="arena-hint"><strong id="phase-label" aria-live="polite">${tx('选择设置，准备开始', 'Choose the setup, then start')}</strong><span id="next-action"></span><div class="phase-steps"><span data-phase="identify">${tx('识别目标', 'Identify')}</span><span data-phase="track">${tx('持续追踪', 'Track')}</span><span data-phase="recall">${tx('回忆选择', 'Select')}</span></div></div><div class="trial-progress" id="trial-progress"></div>
        </section>
        <div class="training-answer-dock"><div class="training-answer-start"><p>${tx('设置就绪后，开始这一轮专注。', 'Ready when you are.')}</p><button class="button" id="start-button">${tx('开始练习', 'Start practice')}</button></div><div class="training-answer-select">
        <div class="selection-row" aria-label="${tx('选择球的编号', 'Ball numbers')}">${Array.from({ length: 8 }, (_, id) => `<button class="number-button" data-ball="${id}" disabled aria-label="${tx(`选择${id + 1}号球`, `Select ball ${id + 1}`)}" aria-pressed="false">${id + 1}</button>`).join('')}</div>
        <div class="recall-actions"><p id="selection-label">${tx('停下后，可点球体、编号或数字键 1–8。', 'When they stop, click a ball, a number, or press keys 1–8.')}</p><button class="button" id="submit-button" disabled>${tx('确认选择', 'Confirm')} <span id="selection-count">0 / ${settings.targets}</span></button></div>
        </div></div><p id="training-save-status" class="caption" role="status">${tx('每轮自动保存到当前浏览器。', 'Each round is saved in this browser.')}</p>
      </div>
      <aside class="panel settings-panel"><div class="settings-title"><h3>${tx('本次设置', 'This setup')}</h3><p class="caption" id="settings-summary">${tx('8 个球 · 普通屏幕三维透视', '8 balls · screen perspective')}</p></div>
        <div class="setting-field"><label for="targets">${tx('追踪目标', 'Targets')}</label><select id="targets"><option value="2">${tx('2 个 · 入门', '2 · easier')}</option><option value="3">${tx('3 个 · 进阶', '3 · harder')}</option><option value="4">${tx('4 个 · 标准', '4 · standard')}</option></select></div>
        <div class="setting-field"><label for="trials">${tx('训练长度', 'Length')}</label><select id="trials"><option value="20">${tx('20 个有效轮', '20 valid rounds')}</option><option value="5">${tx('5 轮快速体验', '5-round trial')}</option></select></div>
        <div class="setting-field"><label for="trackingSeconds">${tx('每轮运动时间', 'Tracking time')}</label><select id="trackingSeconds"><option value="5">${tx('5 秒', '5 seconds')}</option><option value="8">${tx('8 秒 · 标准', '8 seconds · standard')}</option><option value="12">${tx('12 秒', '12 seconds')}</option></select></div>
        <div class="setting-field"><label for="speed">${tx('起始速度指数', 'Starting speed')}</label><input id="speed" type="number" min="0.1" max="4" step="0.1" value="${settings.speed}"></div>
        <button class="button secondary wide" id="save-settings">${tx('应用设置', 'Apply setup')}</button>
        <div class="calibration-status"><h3>${tx('显示与观看条件', 'Display and distance')}</h3><p class="caption" id="calibration-status"></p><button class="button secondary wide" id="open-calibration">${tx('校准显示条件', 'Calibrate the display')}</button></div>
        <label class="check-label" id="distance-check-row" hidden><input type="checkbox" id="distance-confirm">${tx('我已保持校准时的坐姿和观看距离', 'I am keeping the calibrated seat and distance')}</label>
        <hr><h3>${tx('中断后重新开始本轮', 'An interruption restarts this round')}</h3><p class="caption">${tx('暂停、切到后台或画面停顿时，当前未答轮作废。继续时以相同难度重新随机，不影响下一轮速度。', 'Pause, leaving the page, or a stalled frame drops the unanswered round. Continue rebuilds it at the same speed.')}</p><p class="caption" id="assessment-note"></p>
      </aside></div><div id="training-error" role="alert"></div>
      <dialog id="calibration-dialog" class="calibration-dialog"><h2>${tx('校准显示条件', 'Calibrate the display')}</h2><p>${tx('将标准卡片竖放在屏幕前，调整轮廓宽度，使短边与实物一致。也可用尺量短边 53.98 毫米。', 'Hold a card against the screen and match the outline to its short edge, or measure 53.98 mm.')}</p><div class="calibration-reference-wrap"><div id="calibration-reference" aria-hidden="true"><span>53.98 mm</span></div></div>
        <div class="setting-field"><label for="reference-px">轮廓宽度 <output id="reference-value">200</output> 像素</label><input id="reference-px" type="range" min="100" max="${Math.max(250, Math.min(400, innerWidth - 100))}" step="1" value="200"></div>
        <div class="setting-field"><label for="viewing-distance">${tx('眼睛到屏幕的距离，厘米', 'Eye-to-screen distance, cm')}</label><input id="viewing-distance" type="number" min="20" max="150" step="1" value="${this.data.calibration?.viewingDistanceCm || 50}"></div>
        <p class="caption">${tx('距离由你手动填写。该步骤提供显示尺寸估计，训练中请保持位置一致。', 'You enter the distance. Keep the same position during training.')}</p><div class="dialog-actions"><button class="button secondary" id="cancel-calibration">${tx('取消', 'Cancel')}</button><button class="button" id="save-calibration">${tx('保存校准', 'Save calibration')}</button></div></dialog>`;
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
      catch { this.toast('当前浏览器未允许全屏，可在页面中继续。'); }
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
      if (!this.$('#trials option[value="60"]')) this.$('#trials').add(new Option('30–60 个有效轮', '60'));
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
    this.$('#mode-description').textContent = assessment ? tx('固定 4 目标、8 秒追踪。收集 30–60 个有效轮，满足反转与质量条件后估计速度阈值。', '4 targets and 8 seconds of tracking. About 30–60 valid rounds. The threshold stays empty if the rules are not met.') : tx('按自己的节奏选择难度。完整标准练习计入 90 天计划。', 'Choose the difficulty. A full standard practice counts toward the 90-day plan.');
    this.$('#assessment-note').textContent = assessment ? '这是本版本待验证的实验协议。未收集足够有效轮、反转不足或反复触及速度边界时，报告会标为估计不稳定。' : '练习速度指数按有效轮计算。显示条件改变的会话不进入可比趋势。';
    this.updateIdle();
    this.updateCalibration();
  }

  updateIdle() {
    const assessment = this.mode === 'assessment';
    const count = Number(this.$('#trials').value);
    this.$('#selection-count').textContent = '0 / ' + (assessment ? 4 : this.$('#targets').value);
    this.$('#speed-label').textContent = tx('当前速度 ', 'Speed ') + Number(this.$('#speed').value).toFixed(2);
    this.$('#start-button').textContent = assessment ? tx('开始受控测评', 'Start controlled session') : count === 5 ? tx('开始快速体验', 'Start 5-round trial') : tx('开始标准练习', 'Start standard practice');
    this.$('#round-label').textContent = assessment ? tx('30–60 个有效轮', '30–60 valid rounds') : tx('准备开始', 'Ready');
    const minutes = assessment ? tx('预计约 9–18 分钟，随有效轮数变化。', 'About 9–18 minutes, depending on how many valid rounds are needed.') : tx(`预计约 ${Math.max(1, Math.round(count * (2.5 + Number(this.$('#trackingSeconds').value) + 8) / 60))} 分钟。`, `About ${Math.max(1, Math.round(count * (2.5 + Number(this.$('#trackingSeconds').value) + 8) / 60))} min.`);
    this.$('#session-preview').textContent = `${assessment ? tx('4 个目标 · 受控测评', '4 targets · controlled session') : tx(`${this.$('#targets').value} 个目标 · ${count} 轮`, `${this.$('#targets').value} targets · ${count} rounds`)} · ${minutes}${assessment ? tx(' 须先校准并确认距离。', ' Calibrate and confirm the distance first.') : tx(' 会计入本机记录。', ' This is saved on this browser.')}`;
    this.$('#next-action').textContent = tx('下一步：确认本次设置，然后开始。', 'Next: confirm this setup, then start.');
    this.$('#settings-summary').textContent = assessment ? '4 目标 · 2 秒识别 · 8 秒追踪' : '8 个球 · 普通屏幕三维透视';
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
      ? `已校准 · ${calibration.viewingDistanceCm} 厘米观看距离 · 请保持浏览器缩放与屏幕不变`
      : calibration ? '屏幕或缩放已改变，请重新校准。' : '尚未校准。日常练习可直接开始，受控测评需先校准。';
  }

  saveCalibration() {
    try {
      const referencePx = Number(this.$('#reference-px').value);
      const distance = Number(this.$('#viewing-distance').value);
      if (!Number.isFinite(distance) || distance < 20 || distance > 150) throw new Error('观看距离请填写 20–150 厘米。');
      const calibration = { id: makeId(), createdAt: new Date().toISOString(), method: 'physical-card-and-reported-distance', referenceMm: 53.98, referencePx, pxPerMm: referencePx / 53.98, viewingDistanceCm: distance, screenProfile: screenProfile() };
      this.onSavePreferences({ calibration });
      this.data.calibration = calibration;
      this.$('#distance-confirm').checked = false;
      this.$('#calibration-dialog').close();
      this.updateCalibration();
      this.toast('显示校准已保存');
    } catch (error) { this.toast(error.message); }
  }

  settings() {
    return normalizeSettings(Object.fromEntries(['targets', 'trials', 'speed', 'trackingSeconds'].map(key => [key, Number(this.$('#' + key).value)])));
  }

  savePreferences() {
    try { const settings = this.settings(); this.onSavePreferences({ settings, trainingMode: this.mode }); this.data.settings = settings; this.toast('练习设置已保存'); }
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
      if (assessment && !sameScreen(this.data.calibration)) throw new Error('请先校准当前屏幕的显示条件。');
      if (assessment && !this.$('#distance-confirm').checked) throw new Error('请确认坐姿和观看距离与校准时一致。');
      const settings = assessment ? this.data.settings : this.settings();
      this.onSavePreferences({ trainingMode: this.mode, ...(assessment ? {} : { settings }) });
      if (!assessment) this.data.settings = settings;
      this.starting = true;
      this.container.querySelectorAll('.settings-panel input,.settings-panel select,.settings-panel button,#training-mode').forEach(element => { element.disabled = true; });
      this.$('#start-button').disabled = true;
      this.$('#start-button').setAttribute('aria-busy', 'true');
      this.$('#demo-button').disabled = true;
      this.$('#start-button').textContent = tx('检查画面刷新…', 'Checking the display…');
      if (matchMedia('(max-width: 760px)').matches) this.$('#arena-card').scrollIntoView({ block: 'start', behavior: 'instant' });
      const preflight = await this.preflight();
      if (this.destroyed) return;
      if (mode !== this.mode || document.hidden) throw new Error('开始条件已改变，请重新开始。');
      if (assessment && (!sameScreen(this.data.calibration) || !this.$('#distance-confirm').checked)) throw new Error('请重新确认当前显示校准与观看距离。');
      const protocol = makeProtocol(mode, settings);
      if (preflight.observedFps < protocol.quality.minTrackingFps || preflight.maxGapMs > protocol.quality.maxFrameGapMs) throw new Error('画面刷新暂不稳定，请关闭占用较高的程序后重试。');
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

  saveCheckpoint(record) {
    try {
      this.onCheckpoint(record);
      this.$('#training-save-status').textContent = tx('已保存本轮进度 · 记录保留在当前浏览器', 'This round is saved in the current browser.');
    } catch (error) {
      const message = '进度尚未保存。' + error.message;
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
    this.$('#speed-label').textContent = tx('当前速度 ', 'Speed ') + (trial?.speed || state.speed).toFixed(2);
    this.$('#round-label').textContent = state.mode === 'assessment' ? tx(`有效 ${state.validCount} / 30–60 轮`, `Valid ${state.validCount} / 30–60`) : tx(`有效 ${state.validCount} / ${state.protocol.settings.trials} 轮`, `Valid ${state.validCount} / ${state.protocol.settings.trials}`);
    const remain = state.elapsedMs !== undefined ? ` · ${Math.max(0, Math.ceil((state.protocol.trackingMs - state.elapsedMs) / 1000))}${tx(' 秒', 's')}` : '';
    const text = { identify: tx(`记住 ${count} 个高亮目标`, `Remember ${count} lit targets`), track: tx('持续追踪', 'Keep tracking') + remain, recall: tx(`请选择最初的 ${count} 个目标`, `Select the original ${count}`), feedback: trial?.correct ? tx('全部正确 · 下一轮加速', 'All correct · next round faster') : tx(`找对 ${trial?.hits} / ${count} · 下一轮减速`, `${trial?.hits} / ${count} found · next round slower`) };
    const next = { identify: tx('下一步：记住亮起的目标。', 'Next: remember the lit targets.'), track: tx('下一步：只靠运动继续跟随。', 'Next: follow them by motion alone.'), recall: tx('下一步：选满目标后确认。', 'Next: select the full set, then confirm.'), feedback: tx('下一步：看完反馈，等待下一轮。', 'Next: read the feedback, then wait.') };
    this.$('#phase-label').textContent = state.paused ? tx('已暂停 · 当前未答轮重开', 'Paused · this unanswered round will restart') : text[state.phase] || tx('准备开始', 'Ready');
    this.$('#next-action').textContent = state.paused ? tx('继续后：以同一速度重新生成本轮，已答轮保留。', 'Continue restarts this round at the same speed. Answered rounds stay.') : next[state.phase] || '';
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
    this.$('#selection-label').textContent = state.invalidCount ? `已排除 ${state.invalidCount} 个中断轮。有效回忆时选出 ${count} 个目标。` : '点击球体、编号或按数字键选择，按 Enter 确认。';
    const valid = this.runner.validTrials;
    const total = state.mode === 'assessment' ? Math.max(30, Math.min(60, valid.length + 1)) : state.protocol.settings.trials;
    this.$('#trial-progress').innerHTML = Array.from({ length: total }, (_, id) => `<i class="trial-dot ${valid[id] ? valid[id].correct ? 'correct' : 'wrong' : id === valid.length ? 'current' : ''}"></i>`).join('');
  }

  pause(reason = 'manual_pause') { this.runner?.pause(reason); }

  showPause({ reason, restartTrial }) {
    this.pauseReason = reason;
    this.engine.stop();
    this.$('#pause-button').textContent = '继续';
    const overlay = this.$('#arena-message');
    overlay.hidden = false;
    overlay.innerHTML = `<div class="arena-symbol">Ⅱ</div><h2>${reason === 'webgl_lost' ? tx('训练画面已中断', 'The picture stopped') : tx('停一会儿，再继续。', 'Paused.')}</h2><p>${escape(REASONS[reason] || reason)}。${restartTrial ? tx('当前未答轮已排除。继续后以同一速度重新生成本轮，不影响下一轮速度。', 'This unanswered round is excluded. Continue rebuilds it at the same speed and does not change the next speed.') : tx('已答结果保留，继续后进入下一轮。', 'The answer is kept. Continue moves to the next round.')}</p><button class="button" id="resume-button" ${this.error ? 'disabled' : ''}>${tx('继续本次练习', 'Continue')}</button>`;
    this.$('#resume-button').addEventListener('click', () => this.resume());
  }

  resume() {
    if (!this.active || !this.runner.paused || this.error || document.hidden) return;
    if (this.mode === 'assessment' && this.runner.record.quality.comparable === false) {
      this.toast('显示条件已改变。请结束并保留本次记录，再重新开始测评。');
      return;
    }
    this.$('#arena-message').hidden = true;
    this.$('#pause-button').textContent = '暂停';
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
    this.$('#training-error').innerHTML = `<div class="notice error">3D 画面暂不可用。${escape(error.message)} 请结束当前记录后重新载入页面。</div>`;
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
      this.$('#phase-label').textContent = tx('演示 · 识别目标', 'Preview · identify');
      this.$('#next-action').textContent = tx('演示不会写入成绩、历史或计划。', 'This preview is not saved to scores, history, or the plan.');
      await this.wait(1400);
      if (!alive()) return;
      this.engine.setStage({ phase: 'track', targets, selected: [], speed: 0.6 });
      this.$('#phase-label').textContent = tx('演示 · 持续追踪', 'Preview · track');
      await this.wait(1600);
      if (!alive()) return;
      this.engine.stop();
      this.engine.setStage({ phase: 'recall', targets, selected: [0], speed: 0.6 });
      this.$('#phase-label').textContent = tx('演示 · 停下选择', 'Preview · select');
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
