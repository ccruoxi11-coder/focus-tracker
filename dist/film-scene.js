import * as T from './vendor/three.module.js';
import { fibers, neuron } from './anatomy-scene.js?v=10';
import { createTrackingScene } from './tracking-scene.js?v=10';

export function createFilmScene(canvas, { capture = false } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: capture });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .95;
  const prepared = new Map(), pending = new Map();
  let width = 1, height = 1, disposed = false;

  async function build(index, signal) {
    if (index === 0) return fibers(renderer);
    if (index === 2) return createTrackingScene(renderer);
    const response = await fetch(new URL('./media/neuron.json', import.meta.url), { signal });
    if (!response.ok) throw new Error('Unavailable specimen: ' + response.status);
    return neuron(await response.json(), renderer);
  }
  function prepare(index, signal) {
    if (disposed) return Promise.reject(new Error('Exhibit closed'));
    if (prepared.has(index)) return Promise.resolve();
    if (!pending.has(index)) {
      const work = build(index, signal).then(exhibit => {
        if (disposed) exhibit.dispose();
        else prepared.set(index, exhibit);
      }).finally(() => pending.delete(index));
      pending.set(index, work);
    }
    return pending.get(index);
  }
  return {
    prepare,
    render(value) {
      const p = T.MathUtils.clamp(value, 0, 1) * 3;
      const index = Math.min(2, Math.floor(p));
      prepared.get(index)?.render(p - index, width, height);
    },
    resize(w, h) {
      width = Math.max(1, Math.round(w)); height = Math.max(1, Math.round(h));
      renderer.setSize(width, height, false);
    },
    dispose() {
      disposed = true;
      for (const exhibit of prepared.values()) exhibit.dispose();
      prepared.clear();
      renderer.dispose();
    }
  };
}
