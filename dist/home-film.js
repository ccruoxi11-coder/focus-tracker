import { getLocale, onLocale } from './i18n.js?v=1';

const clamp = value => Math.max(0, Math.min(1, value));
const stops = [.06, .55, .774];
// Each handover spans 19% of the scroll track, centred on the exhibit boundary.
const enter = (p, boundary) => clamp((p - boundary + .095) / .19);
const copy = {
  zh: [
    ['从看见结构，\n到练习专注。', '记住目标，跟随移动，停下后再找回来。', '神经纤维 · 走向示意', 'FocusLab · 原创视觉'],
    ['沿着分支，\n看一个神经元。', '绿色为树突，琥珀色为部分重建的轴突。滑动可逐段查看。', '大鼠海马 CA1 · 锥体细胞', 'NeuroMorpho.Org · NMO_00227'],
    ['跟住它们，\n再找回来。', '记住八个球中亮起的三个。颜色褪去后，继续跟随它们。', '八球 · 三个目标', 'FocusLab · 任务演示']
  ],
  en: [
    ['From structure\nto focus.', 'Remember the targets, follow them, then find them when they stop.', 'Neural fibers · path study', 'FocusLab · original artwork'],
    ['Trace a single\nneuron.', 'Dendrites appear in green and the partially traced axon in amber. Scroll to explore.', 'Rat hippocampus · CA1 pyramidal cell', 'NeuroMorpho.Org · NMO_00227'],
    ['Follow them.\nFind them again.', 'Remember the three highlighted spheres. Keep following as their colors fade.', 'Eight spheres · three targets', 'FocusLab · task preview']
  ]
};

export function createHomeFilm(root, { loadMotion }) {
  const canvas = root.querySelector('#film-canvas');
  const deck = root.querySelector('.film-deck');
  const cards = [...deck.querySelectorAll('[data-card]')];
  const slots = cards.map(card => card.querySelector('.film-visual'));
  const selectors = [...root.querySelectorAll('[data-story-step]')];
  const dialog = document.querySelector('#film-video-dialog');
  const video = document.querySelector('#focus-demo-video');
  const status = dialog.querySelector('.film-video-status');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  let dataSaver = Boolean(connection?.saveData);
  const staticMode = () => preference.matches || connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
  const abort = new AbortController();
  let active = false, generation = 0, scene = null, cancelScroll = null;
  let resizeObserver = null, headerObserver = null, progress = 0, chapter = -1, returnFocus = null;
  let lifecycle = null, ready = new Set(), loading = new Set(), failed = new Set();
  let motionApi = null, pressedSkin = null, pressingPointer = null;
  const springs = new Map();
  const text = (zh, en) => getLocale() === 'en' ? en : zh;

  function positionDeck(p) {
    const arrivals = [1, enter(p, 1 / 3), enter(p, 2 / 3), 0];
    deck.style.setProperty('--peek-opacity', 1 - arrivals[1]);
    deck.style.setProperty('--far-peek-opacity', 1 - arrivals[2]);
    cards.forEach((card, i) => {
      const waiting = 1 - arrivals[i], covered = arrivals[i + 1];
      // Each card above this one exposes another 8px of its top edge.
      const inset = -8 * (covered + (i === 0 ? arrivals[2] : 0));
      card.style.setProperty('--card-y', `calc(${100 * waiting}% + ${20 * waiting + inset}px)`);
      card.style.setProperty('--card-scale', 1 - .04 * covered);
      card.style.setProperty('--poster-y', `${10 * (covered - waiting)}px`);
    });
    // The fixed WebP is already visible when the shared canvas changes hands.
    // Tie the brief blend to position so a reverse drag restores the same frame.
    const distance = Math.min(Math.abs(p - 1 / 3), Math.abs(p - 2 / 3));
    canvas.style.opacity = clamp(distance / .045);
  }

  function draw() {
    if (!scene || !ready.has(chapter) || dialog.open) return;
    try {
      scene.render(progress);
      canvas.hidden = false;
      root.dataset.scene = 'ready';
    } catch {
      failed.add(chapter);
      ready.delete(chapter);
      canvas.hidden = true;
      root.dataset.scene = 'fallback';
    }
  }
  async function prepare(step) {
    if (!scene || ready.has(step) || failed.has(step) || loading.has(step)) return;
    const owner = scene;
    loading.add(step);
    try {
      await owner.prepare(step, lifecycle.signal);
      if (owner !== scene) return;
      ready.add(step);
      if (chapter === step) draw();
    } catch {
      if (owner !== scene) return;
      failed.add(step);
      if (chapter === step) root.dataset.scene = 'fallback';
    } finally { if (owner === scene) loading.delete(step); }
  }

  function render(value, force = false) {
    if (!active || document.hidden) return;
    const next = clamp(value);
    if (!force && Math.abs(next - progress) < .0005) return;
    progress = next;
    const step = Math.min(2, Math.floor(next * 3));
    root.dataset.progress = next.toFixed(3);
    root.style.setProperty('--film-progress', next);
    positionDeck(root.classList.contains('film-static') ? stops[step] : next);
    if (step !== chapter || force) {
      if (canvas.parentElement !== slots[step]) {
        canvas.hidden = true;
        slots[step].appendChild(canvas);
      }
      chapter = step;
      root.dataset.chapter = String(step);
      const strings = copy[getLocale()][step];
      root.querySelector('#film-title').textContent = strings[0];
      root.querySelector('#film-description').textContent = strings[1];
      root.querySelector('#specimen-name').textContent = strings[2];
      root.querySelector('#specimen-credit').textContent = strings[3];
      root.querySelector('#specimen-credit').hash = ['fibers', 'neuron', 'tracking'][step];
      root.querySelector('.film-frame').textContent = '0' + (step + 1) + ' / 03';
      cards.forEach((card, index) => { card.inert = index !== step; });
      selectors.forEach((button, index) => button.setAttribute('aria-pressed', String(index === step)));
    }
    if (scene && !ready.has(step)) {
      canvas.hidden = true;
      root.dataset.scene = failed.has(step) ? 'fallback' : 'loading';
      prepare(step);
    } else {
      draw();
    }
  }
  function releaseScene() {
    scene?.dispose();
    scene = null;
    ready.clear(); loading.clear(); failed.clear();
    canvas.hidden = true;
  }
  function resize() {
    if (!active || !scene) return;
    // Layout dimensions stay stable even while CSS scales a card in the stack.
    const { clientWidth: width, clientHeight: height } = slots[0];
    if (width > 0 && height > 0) { scene.resize(width, height); render(progress, true); }
  }
  function stop() {
    active = false;
    generation += 1;
    lifecycle?.abort();
    cancelScroll?.(); cancelScroll = null;
    resizeObserver?.disconnect(); resizeObserver = null;
    headerObserver?.disconnect(); headerObserver = null;
    resetButtons();
    unloadVideo();
    if (dialog.open) dialog.close();
    releaseScene();
    root.dataset.active = 'false';
  }
  async function start() {
    if (active || document.hidden) return;
    active = true;
    const token = ++generation;
    root.dataset.active = 'true';
    lifecycle = new AbortController();
    const usePosters = staticMode();
    root.classList.toggle('film-static', Boolean(usePosters));
    root.dataset.scene = usePosters ? 'static' : 'loading';
    render(progress, true);
    if (!usePosters) {
      // Bind scrolling independently of GPU startup or a slow model request.
      loadMotion().then(motion => {
        if (!active || generation !== token) return;
        motionApi = motion;
        const bar = document.querySelector('.landing-bar');
        let previousHeight = -1;
        const bindScroll = () => {
          if (!active || generation !== token) return;
          const height = bar.offsetHeight;
          if (height === previousHeight) return;
          previousHeight = height;
          cancelScroll?.();
          cancelScroll = motion.scroll(value => render(value), { target: root, offset: [`start ${height}px`, 'end end'] });
        };
        bindScroll();
        headerObserver = new ResizeObserver(bindScroll);
        headerObserver.observe(bar);
      }).catch(() => { if (generation === token) root.classList.add('film-static'); });
      try {
        const module = await import('./film-scene.js?v=9');
        if (!active || generation !== token) return;
        scene = module.createFilmScene(canvas);
        resize();
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(slots[0]);
      } catch { if (generation === token) { releaseScene(); root.dataset.scene = 'fallback'; } }
    }
    render(progress, true);
  }
  function selectChapter(index) {
    const value = stops[index];
    if (value === undefined || !active) return;
    if (preference.matches || root.classList.contains('film-static')) { render(value, true); return; }
    const rect = root.getBoundingClientRect();
    const header = document.querySelector('.landing-bar').getBoundingClientRect().height;
    const start = rect.top + document.documentElement.scrollTop - header;
    const distance = rect.height - innerHeight + header;
    window.scrollTo({ top: start + value * distance, behavior: 'smooth' });
  }
  function selectCaptions() {
    for (const track of video.textTracks) track.mode = track.language === getLocale() ? 'showing' : 'disabled';
  }
  function unloadVideo() {
    if (!video.hasAttribute('src')) return;
    video.pause();
    video.removeAttribute('src');
    for (const track of video.querySelectorAll('track')) track.removeAttribute('src');
    video.load();
  }
  function openFilm(button) {
    if (!active) return;
    returnFocus = button;
    status.textContent = '';
    dialog.showModal();
    for (const track of video.querySelectorAll('track')) track.src = track.dataset.src;
    video.src = video.dataset.src;
    selectCaptions();
    video.play().catch(() => { status.textContent = text('点视频中的播放按钮，开始观看。', 'Use the video play control to begin.'); });
  }
  const options = { signal: abort.signal };
  function resetButtons() {
    for (const [skin, animation] of springs) {
      animation.stop();
      skin.style.removeProperty('transform');
    }
    springs.clear();
    pressedSkin?.style.removeProperty('transform');
    pressedSkin = null;
    pressingPointer = null;
  }
  function releaseButton() {
    const skin = pressedSkin;
    pressedSkin = null;
    pressingPointer = null;
    if (!skin) return;
    if (!motionApi || preference.matches || !active) {
      skin.style.removeProperty('transform');
      return;
    }
    const animation = motionApi.animate(skin, { transform: ['scale(1.02, .96)', 'scale(1, 1)'] },
      { type: 'spring', duration: .3, bounce: .19 });
    springs.set(skin, animation);
    animation.then(() => {
      if (springs.get(skin) !== animation) return;
      springs.delete(skin);
      skin.style.removeProperty('transform');
    });
  }
  function pressButton(target, pointerId) {
    if (!active || preference.matches) return;
    const skin = target.closest('button')?.querySelector('.jelly-button-skin');
    if (!skin) return;
    if (pressedSkin && pressedSkin !== skin) releaseButton();
    springs.get(skin)?.stop();
    springs.delete(skin);
    pressedSkin = skin;
    pressingPointer = pointerId;
    skin.style.transform = 'scale(1.02, .96)';
  }
  root.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) pressButton(event.target, event.pointerId);
  }, options);
  function endPointer(event) {
    if (event.pointerId === pressingPointer) releaseButton();
  }
  window.addEventListener('pointerup', endPointer, options);
  window.addEventListener('pointercancel', endPointer, options);
  root.addEventListener('keydown', event => {
    if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) pressButton(event.target, 'key');
  }, options);
  window.addEventListener('keyup', event => {
    if (pressingPointer === 'key' && (event.key === ' ' || event.key === 'Enter')) releaseButton();
  }, options);
  window.addEventListener('blur', resetButtons, options);
  document.querySelector('#landing').addEventListener('click', event => {
    const chapterButton = event.target.closest('[data-story-step]');
    if (chapterButton) selectChapter(Number(chapterButton.dataset.storyStep));
    const watch = event.target.closest('[data-story-watch]');
    if (watch) openFilm(watch);
  }, options);
  dialog.querySelector('[data-story-close]').addEventListener('click', () => dialog.close(), options);
  dialog.addEventListener('close', () => { unloadVideo(); draw(); if (returnFocus?.offsetParent) returnFocus.focus({ preventScroll: true }); }, options);
  video.addEventListener('loadedmetadata', selectCaptions, options);
  video.addEventListener('error', () => { status.textContent = text('视频暂时无法播放。可以用首页的三个阶段查看演示。', 'The film is unavailable. Use the three chapter buttons to explore the preview.'); }, options);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); releaseScene(); root.dataset.scene = 'fallback'; render(progress, true); }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (document.body.dataset.page === 'home') start(); }, options);
  window.addEventListener('pagehide', stop, options);
  window.addEventListener('pageshow', () => { if (document.body.dataset.page === 'home') start(); }, options);
  preference.addEventListener('change', () => { if (active) { stop(); start(); } }, options);
  connection?.addEventListener('change', () => {
    // A fluctuating speed estimate must not collapse a pinned, in-progress story.
    // Recheck connection speed on the next visit; honour explicit Data Saver now.
    if (dataSaver === Boolean(connection.saveData)) return;
    dataSaver = Boolean(connection.saveData);
    if (active && Boolean(staticMode()) !== root.classList.contains('film-static')) { stop(); start(); }
  }, options);
  const removeLocale = onLocale(() => { if (active) render(progress, true); selectCaptions(); });
  return { start, stop, dispose() { stop(); removeLocale(); abort.abort(); } };
}
