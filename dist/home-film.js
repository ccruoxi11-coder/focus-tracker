import { getLocale, onLocale } from './i18n.js?v=1';

const clamp = value => Math.max(0, Math.min(1, value));
const stops = [.08, .50, .88];
const copy = {
  zh: [
    ['把该看住的，\n看住。', '八个球，三个目标。记住它们，跟随移动，再找回来。'],
    ['颜色消失，\n专注继续。', '所有球变成同一种颜色。继续看住刚才的三个。'],
    ['停下，再把它们\n找回来。', '运动停下，编号出现。正式练习时，在这一步找回最初的目标。']
  ],
  en: [
    ['Keep the targets in sight.', 'Eight spheres. Three targets. Remember, follow, and find them again.'],
    ['The color fades. Your focus stays.', 'Every sphere looks the same. Keep following your original three.'],
    ['They stop. You find them.', 'Motion stops, numbers appear. In a real session, this is where you select your targets.']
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
  const abort = new AbortController();
  let active = false, generation = 0, scene = null, cancelScroll = null;
  let resizeObserver = null, progress = 0, chapter = -1, returnFocus = null;
  let posterChapter = 0;
  const text = (zh, en) => getLocale() === 'en' ? en : zh;

  function render(value, force = false) {
    if (!active || document.hidden) return;
    const next = clamp(value);
    if (!force && Math.abs(next - progress) < .0005) return;
    progress = next;
    const step = next < .27 ? 0 : next < .77 ? 1 : 2;
    root.dataset.progress = next.toFixed(3);
    root.style.setProperty('--film-progress', next);
    root.querySelector('.film-frame').textContent = `${String(Math.round(next * 239) + 1).padStart(3, '0')} / 240`;
    if (step !== chapter || force) {
      chapter = step;
      root.dataset.chapter = String(step);
      const strings = copy[getLocale()][step];
      root.querySelector('#film-title').textContent = strings[0];
      root.querySelector('#film-description').textContent = strings[1];
      root.querySelectorAll('[data-story-step]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.storyStep) === step)));
    }
    if (scene) {
      try { scene.render(preference.matches ? stops[step] : next); }
      catch { releaseScene(); root.dataset.scene = 'fallback'; }
    }
    if (!scene && posterChapter !== step) {
      posterChapter = step;
      poster.src = `./media/focus-${['identify', 'track', 'recall'][step]}.webp`;
    }
  }
  function releaseScene() {
    scene?.dispose();
    scene = null;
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
    cancelScroll?.(); cancelScroll = null;
    resizeObserver?.disconnect(); resizeObserver = null;
    video.pause();
    if (dialog.open) dialog.close();
    releaseScene();
    root.dataset.active = 'false';
  }
  async function start() {
    if (active || document.hidden) return;
    active = true;
    const token = ++generation;
    root.dataset.active = 'true';
    root.classList.toggle('film-static', preference.matches);
    root.dataset.scene = preference.matches ? 'static' : 'loading';
    render(progress, true);
    if (!preference.matches) {
      try {
        const module = await import('./film-scene.js?v=4.0.0');
        if (!active || generation !== token) return;
        scene = module.createFilmScene(canvas);
        canvas.hidden = false;
        resize();
        root.dataset.scene = 'ready';
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(visual);
      } catch { releaseScene(); root.dataset.scene = 'fallback'; }
      try {
        const motion = await loadMotion();
        if (!active || generation !== token) return;
        const header = document.querySelector('.landing-bar').getBoundingClientRect().height;
        cancelScroll = motion.scroll(value => render(value), { target: root, offset: [`start ${header}px`, 'end end'] });
      } catch { root.classList.add('film-static'); }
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
  function openFilm(button) {
    if (!active) return;
    returnFocus = button;
    status.textContent = '';
    dialog.showModal();
    video.currentTime = 0;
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
  dialog.addEventListener('close', () => { video.pause(); if (returnFocus?.offsetParent) returnFocus.focus({ preventScroll: true }); }, options);
  video.addEventListener('loadedmetadata', selectCaptions, options);
  video.addEventListener('error', () => { status.textContent = text('视频暂时无法播放。可以用首页的三个阶段查看演示。', 'The film is unavailable. Use the three chapter buttons to explore the preview.'); }, options);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); releaseScene(); root.dataset.scene = 'fallback'; render(progress, true); }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (document.body.dataset.page === 'home') start(); }, options);
  window.addEventListener('pagehide', stop, options);
  window.addEventListener('pageshow', () => { if (document.body.dataset.page === 'home') start(); }, options);
  preference.addEventListener('change', () => { if (active) { stop(); start(); } }, options);
  const removeLocale = onLocale(() => { if (active) render(progress, true); selectCaptions(); });
  return { start, stop, dispose() { stop(); removeLocale(); abort.abort(); } };
}
