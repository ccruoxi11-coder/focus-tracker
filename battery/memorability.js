// Continuous scene recognition, adapted from flowersteam/cognitive-testbattery.
// The locally illustrated scenes and shorter long lags define a FocusLab practice version.
const sceneCount = 80;
const trialCount = 32;
const exposureMs = 1000;
const fixationMs = 1400;

function shuffled(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Each layout has four disjoint start/end pairs, at lags of 2, 3, 4 and 5 trials.
const shortLayouts = [
  [[0, 2], [4, 7], [5, 9], [3, 8]],
  [[0, 2], [7, 10], [4, 8], [1, 6]],
  [[1, 3], [5, 8], [2, 6], [4, 9]],
  [[1, 3], [7, 10], [2, 6], [0, 5]],
  [[2, 4], [7, 10], [5, 9], [1, 6]],
  [[6, 8], [0, 3], [5, 9], [2, 7]],
  [[7, 9], [3, 6], [4, 8], [0, 5]],
  [[8, 10], [2, 5], [3, 7], [1, 6]],
];

function sessionTrials() {
  // Interleave the three room categories in the sample pool so each appears in every session.
  const rooms = Array.from({length: sceneCount}, (_, i) => i + 1);
  const byType = [0, 1, 2].map(k => shuffled(rooms.filter(n => (n - 1) % 3 === k)));
  const selected = [];
  for (let i = 0; i < trialCount - 10; i++) selected.push(byType[i % 3].pop());
  const available = shuffled(selected);
  const trials = Array(trialCount).fill(null);
  function pair(start, end, kind) {
    const scene = available.pop();
    trials[start] = {scene, kind: 'first', lag: null};
    trials[end] = {scene, kind, lag: end - start};
  }
  const early = shuffled([0, 1, 2]);
  const late = shuffled([27, 28, 29, 30, 31]);
  pair(early[0], late[0], 'long');
  pair(early[1], late[1], 'long');
  const layouts = shuffled(shortLayouts);
  for (const [i, offset] of [3, 15].entries()) {
    for (const [start, end] of layouts[i]) pair(offset + start, offset + end, 'short');
  }
  return trials.map(trial => trial || {scene: available.pop(), kind: 'filler', lag: null});
}

async function prepareImage(scene, signal) {
  const image = new Image();
  image.alt = 'Interior scene';
  image.width = 448;
  image.height = 336;
  image.style.cssText = 'display:block;width:100%;max-width:28rem;height:auto;max-height:40svh;object-fit:contain;margin:auto';
  const address = new URL('./scenes/room-' + String(scene).padStart(2, '0') + '.webp', import.meta.url);
  await new Promise((resolve, reject) => {
    function finish() {
      signal.removeEventListener('abort', cancel);
      image.onload = null;
      image.onerror = null;
    }
    function cancel() {
      finish();
      image.removeAttribute('src');
      reject(new DOMException('Practice ended', 'AbortError'));
    }
    if (signal.aborted) { cancel(); return; }
    signal.addEventListener('abort', cancel, {once: true});
    image.onload = () => { finish(); resolve(); };
    image.onerror = () => { finish(); reject(new Error('A room image could not load. Please retry the session.')); };
    image.src = address.href;
  });
  if (image.decode) await image.decode();
  return [scene, image];
}

async function runMemorability(ctx) {
  const trials = sessionTrials();
  ctx.prompt('Preparing room illustrations…');
  const unique = [...new Set(trials.map(trial => trial.scene))];
  const images = new Map(await Promise.all(unique.map(scene => prepareImage(scene, ctx.signal))));
  const cross = document.createElement('span');
  cross.textContent = '+';
  cross.setAttribute('aria-label', 'Fixation');
  cross.style.cssText = 'display:grid;place-items:center;width:100%;max-width:28rem;aspect-ratio:4/3;max-height:40svh;margin:auto;font:400 2rem/1 sans-serif';
  let hits = 0;
  let falseAlarms = 0;
  let shortHits = 0;
  let longHits = 0;
  ctx.prompt('Respond only when the exact room repeats.');
  for (const [i, trial] of trials.entries()) {
    ctx.progress(i + 1, trials.length);
    ctx.show(cross);
    await ctx.wait(fixationMs);
    ctx.show(images.get(trial.scene));
    await ctx.frame();
    const onset = ctx.now();
    const response = await ctx.choose([{value: 'repeat', label: 'Seen before', key: 'j'}], {timeout: exposureMs});
    // Responding early must never shorten the stimulus exposure or the trial cadence.
    const remaining = exposureMs - (ctx.now() - onset);
    if (remaining > 0) await ctx.wait(remaining);
    const expected = trial.kind === 'short' || trial.kind === 'long';
    const pressed = response.value === 'repeat';
    if (pressed && expected) hits++;
    if (pressed && !expected) falseAlarms++;
    if (pressed && trial.kind === 'short') shortHits++;
    if (pressed && trial.kind === 'long') longHits++;
    ctx.record({
      sceneId: trial.scene, sceneSet: 'focuslab-rooms-v1', condition: trial.kind,
      lag: trial.lag, response: pressed ? 'repeat' : 'withheld',
      rtMs: response.rtMs, correct: pressed === expected,
    });
  }
  ctx.summary([
    {label: 'Repeats detected', value: hits + ' / 10'},
    {label: 'False alarms on new scenes', value: falseAlarms + ' / 22'},
    {label: 'Short-lag hits', value: shortHits + ' / 8'},
    {label: 'Long-lag hits', value: longHits + ' / 2'},
  ]);
}

export const memorabilityTasks = [{
  id: 'memorability',
  title: 'Scene recognition',
  group: 'Memory',
  description: 'Spot a room you have seen earlier in a stream of interiors.',
  instructions: 'Watch each room for one second. Tap Seen before or press J while an exact repeat is on screen. Let a new room pass without responding. A + separates rooms.',
  duration: 'About 80 sec',
  protocol: '32 presentations. FocusLab illustrated rooms replace the research photographs. Short gaps are 2–5 trials and long gaps are 25–31 trials.',
  run: runMemorability,
}];
