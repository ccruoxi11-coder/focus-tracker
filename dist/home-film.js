import { getLocale, onLocale } from './i18n.js?v=1';

const clamp = value => Math.max(0, Math.min(1, value));
const stops = [.06, .55, .774];
const posters = ['focus-cortex', 'focus-neuron', 'focus-tracking'];
const copy = {
  zh: [
    ['从看见结构，\n到练习专注。', '记住目标，跟随移动，停下后再找回来。', '成人脑皮层 · 三分之四视图', 'Human Reference Atlas · v1.3'],
    ['沿着分支，\n看一个神经元。', '蓝色为树突，赭色为部分重建的轴突。滑动可逐段查看。', '大鼠海马 CA1 · 锥体细胞', 'NeuroMorpho.Org · NMO_00227'],
    ['跟住它们，\n再找回来。', '记住八个球中亮起的三个。颜色褪去后，继续跟随它们。', '八球 · 三个目标', 'FocusLab · 任务演示']
  ],
  en: [
    ['From structure\nto focus.', 'Remember the targets, follow them, then find them when they stop.', 'Adult cortex · three-quarter view', 'Human Reference Atlas · v1.3'],
    ['Trace a single\nneuron.', 'Dendrites appear in blue and the partially traced axon in ochre. Scroll to explore.', 'Rat hippocampus · CA1 pyramidal cell', 'NeuroMorpho.Org · NMO_00227'],
    ['Follow them.\nFind them again.', 'Remember the three highlighted spheres. Keep following as their colors fade.', 'Eight spheres · three targets', 'FocusLab · task preview']
  ]
};

export function createHomeFilm(root, { loadMotion }) {
  const canvas = root.querySelector('#film-canvas');
  const poster = root.querySelector('.film-poster');
  const visual = root.querySelector('.film-visual');
  const dialog = document.querySelector('#film-video-dialog');
  const video = document.querySelector('#focus-demo-video');
  const status = dialog.querySelector('.film-video-status');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  let dataSaver = Boolean(connection?.saveData);
  const staticMode = () => preference.matches || connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
  const abort = new AbortController();
  let active = false, generation = 0, scene = null, cancelScroll = null;
  let resizeObserver = null, progress = 0, chapter = -1, returnFocus = null;
  let lifecycle = null, ready = new Set(), loading = new Set(), failed = new Set();
  const text = (zh, en) => getLocale() === 'en' ? en : zh;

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
    if (step !== chapter || force) {
      chapter = step;
      root.dataset.chapter = String(step);
      const strings = copy[getLocale()][step];
      root.querySelector('#film-title').textContent = strings[0];
      root.querySelector('#film-description').textContent = strings[1];
      root.querySelector('#specimen-name').textContent = strings[2];
      root.querySelector('#specimen-credit').textContent = strings[3];
      root.querySelector('#specimen-credit').hash = ['cortex', 'neuron', 'tracking'][step];
      root.querySelector('.film-frame').textContent = '0' + (step + 1) + ' / 03';
      const image = './media/' + posters[step] + '.webp';
      if (poster.getAttribute('src') !== image) poster.src = image;
      root.querySelectorAll('[data-story-step]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.storyStep) === step)));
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
    const { width, height } = visual.getBoundingClientRect();
    if (width > 0 && height > 0) { scene.resize(width, height); render(progress, true); }
  }
  function stop() {
    active = false;
    generation += 1;
    lifecycle?.abort();
    cancelScroll?.(); cancelScroll = null;
    resizeObserver?.disconnect(); resizeObserver = null;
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
        const header = document.querySelector('.landing-bar').getBoundingClientRect().height;
        cancelScroll = motion.scroll(value => render(value), { target: root, offset: [`start ${header}px`, 'end end'] });
      }).catch(() => { if (generation === token) root.classList.add('film-static'); });
      try {
        const module = await import('./film-scene.js?v=5');
        if (!active || generation !== token) return;
        scene = module.createFilmScene(canvas);
        resize();
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(visual);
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
