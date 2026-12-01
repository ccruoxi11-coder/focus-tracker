import { mkdir, readFile, writeFile, stat, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Only the exhibition scene (including its credited single-cell tracing) is recorded. This script
// never imports the application, training runner, or browser-local user records.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = (process.env.FOCUS_LAB_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const output = new URL('../dist/media/', import.meta.url);
const browser = await chromium.launch({
  ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}),
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']
});
const codecs = ['video/mp4;codecs=avc1.42001E', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8'];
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
    await page.route(base + '/__focus_media_renderer', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="en"><meta charset="utf-8"><body style="margin:0"><canvas id="scene"></canvas><canvas id="capture"></canvas></body></html>' }));
    await page.goto(base + '/__focus_media_renderer');
    await page.evaluate(async () => {
      const { createFilmScene } = await import('/film-scene.js');
      window.mediaScene = createFilmScene(document.querySelector('#scene'), { capture: true });
      await Promise.all([0, 1, 2].map(index => window.mediaScene.prepare(index)));
      window.mediaCapture = document.querySelector('#capture');
      window.mediaContext = window.mediaCapture.getContext('2d', { alpha: false });
      window.drawMedia = (progress, width, height, film = false) => {
        const source = document.querySelector('#scene');
        if (window.mediaCapture.width !== width || window.mediaCapture.height !== height) {
          window.mediaCapture.width = width;
          window.mediaCapture.height = height;
          window.mediaScene.resize(width, height);
        }
        window.mediaScene.render(progress);
        window.mediaContext.drawImage(source, 0, 0, width, height);
        if (film) {
          // The cards provide their silver backing in CSS. Composite it into
          // the standalone film as well, so playback opens on the same field.
          window.mediaContext.save();
          window.mediaContext.globalCompositeOperation = 'multiply';
          window.mediaContext.fillStyle = '#edf0f2';
          window.mediaContext.fillRect(0, 0, width, height);
          window.mediaContext.restore();
        }
      };
    });
    const stills = [
      { file: 'focus-fibers.webp', progress: .08 },
      { file: 'focus-neuron.webp', progress: .63 },
      { file: 'focus-tracking.webp', progress: .77 },
      { file: 'focus-identify.webp', progress: .775 },
      { file: 'focus-track.webp', progress: .87 },
      { file: 'focus-recall.webp', progress: .966 }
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
      window.drawMedia(0, width, height, true);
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
          const progress = elapsed < 3300 ? elapsed / 3300 / 3
            : elapsed < 6800 ? (1 + (elapsed - 3300) / 3500) / 3
            : (2 + (elapsed - 6800) / 5200) / 3;
          window.drawMedia(progress, width, height, true);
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
    if (!(await readFile(new URL('focus-demo.mp4', output))).includes(Buffer.from('avcC'))) throw new Error('Expected an H.264/AVC track.');
    const mediaFiles = [...stills.map(still => still.file), 'focus-demo.mp4', 'focus-demo.en.vtt'];
    const manifest = {
      source: 'The neural-fiber composition and the eight-sphere task are original FocusLab illustrations. The single-cell scene depicts the credited NeuroMorpho.Org reconstruction NMO_00227.',
      scene: '../film-scene.js',
      attribution: 'See SOURCES.md and the material credits linked from the homepage for anatomy source identifiers, authors, modifications and licenses.',
      video: { ...metadata, codec: 'H.264/AVC', captions: ['en'] },
      files: await Promise.all(mediaFiles.map(async file => ({ file, bytes: (await stat(new URL(file, output))).size })))
    };
    await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
    console.log(JSON.stringify(manifest));
    await page.evaluate(() => window.mediaScene.dispose());
  }
} finally { await browser.close(); }
