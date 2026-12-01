import { mkdir, readFile, writeFile, stat, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Original project media. Only the presentation scene is recorded; this script
// never imports the application, training runner, or browser-local user records.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = (process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const output = new URL('../dist/media/', import.meta.url);
const browser = await chromium.launch({
  ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}),
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']
});
const codecs = ['video/mp4;codecs=avc1.42001E', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8'];
const context = await browser.newContext({ viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const scriptErrors = [];
page.on('pageerror', error => scriptErrors.push(error.message));

try {
  const support = await page.evaluate(codecs => Object.fromEntries(codecs.map(codec => [codec, MediaRecorder.isTypeSupported(codec)])), codecs);
  console.log(JSON.stringify({ recorderSupport: support }));
  if (process.argv.includes('--probe')) process.exitCode = 0;
  else {
    await mkdir(output, { recursive: true });
    await readFile(new URL('../dist/film-scene.js', import.meta.url));
    await page.route(base + '/__focus_media_renderer', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body style="margin:0"><canvas id="scene"></canvas><canvas id="capture"></canvas></body></html>' }));
    await page.goto(base + '/__focus_media_renderer');
    await page.evaluate(async () => {
      const { createFilmScene } = await import('/film-scene.js');
      window.mediaScene = createFilmScene(document.querySelector('#scene'));
      window.mediaCapture = document.querySelector('#capture');
      window.mediaContext = window.mediaCapture.getContext('2d', { alpha: false });
      window.drawMedia = (progress, width, height, title = '') => {
        const source = document.querySelector('#scene');
        if (window.mediaCapture.width !== width || window.mediaCapture.height !== height) {
          window.mediaCapture.width = width;
          window.mediaCapture.height = height;
          window.mediaScene.resize(width, height);
        }
        window.mediaScene.render(progress);
        const ctx = window.mediaContext;
        ctx.drawImage(source, 0, 0, width, height);
        if (!title) return;
        const shade = ctx.createLinearGradient(0, 0, 0, height * .4);
        shade.addColorStop(0, 'rgba(241,247,248,.98)');
        shade.addColorStop(1, 'rgba(241,247,248,0)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, width, height * .4);
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#21647a';
        ctx.font = '600 15px "Segoe UI", sans-serif';
        ctx.letterSpacing = '2px';
        ctx.fillText('FOCUS LAB  /  MOTION STUDY', 48, 32);
        ctx.letterSpacing = '0px';
        ctx.fillStyle = '#173e50';
        ctx.font = '650 42px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.fillText(title, 48, 72);
        ctx.fillStyle = '#4b6271';
        ctx.font = '15px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.fillText('原创演示画面 · 不计入训练成绩', 48, height - 40);
      };
    });
    const stills = [
      { file: 'focus-identify.webp', progress: .10, phase: 'identify' },
      { file: 'focus-track.webp', progress: .52, phase: 'track' },
      { file: 'focus-recall.webp', progress: .96, phase: 'recall' }
    ];
    for (const still of stills) {
      const encoded = await page.evaluate(progress => {
        window.drawMedia(progress, 1280, 960);
        return window.mediaCapture.toDataURL('image/webp', .88).split(',')[1];
      }, still.progress);
      await writeFile(new URL(still.file, output), Buffer.from(encoded, 'base64'));
      console.log(JSON.stringify({ image: still.file, bytes: (await stat(new URL(still.file, output))).size }));
    }
    const mime = codecs.find(codec => support[codec]);
    if (!mime) throw new Error('This browser has no supported video recorder codec.');
    const video = await page.evaluate(async mime => {
      const width = 960, height = 720, duration = 12000;
      window.drawMedia(0, width, height, '先记住亮起的目标。');
      const stream = window.mediaCapture.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2000000 });
      const chunks = [];
      const finished = new Promise((resolve, reject) => {
        recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
        recorder.addEventListener('error', event => reject(new Error(event.error?.message || 'Video recorder failed.')));
        recorder.addEventListener('stop', async () => {
          stream.getTracks().forEach(track => track.stop());
          const bytes = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer());
          let binary = '';
          for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
          resolve({ mime, encoded: btoa(binary) });
        });
      });
      recorder.start(500);
      const begin = performance.now();
      await new Promise(resolve => {
        const frame = time => {
          const elapsed = Math.min(duration, time - begin);
          const progress = elapsed < 3000 ? elapsed / 3000 * .22
            : elapsed < 9000 ? .25 + (elapsed - 3000) / 6000 * .50
            : elapsed < 11000 ? .80 + (elapsed - 9000) / 2000 * .12 : .96;
          const title = elapsed < 3000 ? '先记住亮起的目标。' : elapsed < 9000 ? '颜色消失，持续追踪。' : elapsed < 11000 ? '停下后，找回原来的目标。' : '看看，你是否还记得。';
          window.drawMedia(progress, width, height, title);
          if (elapsed < duration) requestAnimationFrame(frame);
          else { recorder.stop(); resolve(); }
        };
        requestAnimationFrame(frame);
      });
      return finished;
    }, mime);
    const isMP4 = mime.startsWith('video/mp4');
    const sourceFile = new URL(isMP4 ? 'focus-demo.mp4' : 'focus-demo-source.webm', output);
    await writeFile(sourceFile, Buffer.from(video.encoded, 'base64'));
    if (!isMP4) {
      if (!process.env.FFMPEG_PATH) throw new Error('WebM recorded. Set FFMPEG_PATH to transcode the original recording to MP4.');
      const converted = spawnSync(process.env.FFMPEG_PATH, ['-y', '-i', fileURLToPath(sourceFile), '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', fileURLToPath(new URL('focus-demo.mp4', output))], { encoding: 'utf8' });
      if (converted.status !== 0) throw new Error(converted.stderr);
      await unlink(sourceFile);
    }
    const metadata = await page.evaluate(async base => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = base + '/media/focus-demo.mp4?verify=' + Date.now();
      document.body.appendChild(video);
      await new Promise((resolve, reject) => {
        video.addEventListener('loadedmetadata', resolve, { once: true });
        video.addEventListener('error', () => reject(new Error('Generated video cannot be decoded: ' + video.error?.message)), { once: true });
      });
      if (!Number.isFinite(video.duration) || video.duration < 10 || !video.videoWidth || !video.videoHeight) throw new Error('Invalid generated video metadata.');
      await video.play();
      await new Promise(resolve => setTimeout(resolve, 250));
      video.pause();
      const result = { duration: video.duration, width: video.videoWidth, height: video.videoHeight, mime: 'video/mp4', played: video.currentTime > 0 };
      video.remove();
      return result;
    }, base);
    if (!metadata.played) throw new Error('The recorded video did not advance during the playback check.');
    if (scriptErrors.length) throw new Error(scriptErrors.join('\n'));
    const mediaFiles = [...stills.map(still => still.file), 'focus-demo.mp4'];
    const manifest = {
      source: 'Original Focus Lab Three.js presentation scene. Not a real training session or a user result.',
      scene: '../film-scene.js',
      license: 'Project-authored presentation assets; Three.js MIT attribution remains in dist/vendor/THREE-LICENSE.txt.',
      video: metadata,
      files: await Promise.all(mediaFiles.map(async file => ({ file, bytes: (await stat(new URL(file, output))).size })))
    };
    await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
    console.log(JSON.stringify(manifest));
    await page.evaluate(() => window.mediaScene.dispose());
  }
} finally { await browser.close(); }
