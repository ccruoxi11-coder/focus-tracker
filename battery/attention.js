// Adapted from the Enumeration, Go/No-go and LIB tasks in flowersteam/cognitive-testbattery.
const size = 320;
const center = size / 2;
const gray = '#808080';

function shuffled(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeField(label) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.style.width = 'min(100%, 40vh, 320px)';
  canvas.style.height = 'auto';
  canvas.style.display = 'block';
  canvas.style.margin = 'auto';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  return canvas;
}

function clear(g) {
  g.fillStyle = gray;
  g.fillRect(0, 0, size, size);
}

function cross(g, horizontal = 9, vertical = 9) {
  g.lineWidth = 2;
  g.strokeStyle = '#141414';
  g.beginPath();
  g.moveTo(center - horizontal, center);
  g.lineTo(center + horizontal, center);
  g.moveTo(center, center - vertical);
  g.lineTo(center, center + vertical);
  g.stroke();
}

function noiseMask(g) {
  const image = g.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const level = Math.floor(Math.random() * 256);
    image.data[i] = image.data[i + 1] = image.data[i + 2] = level;
    image.data[i + 3] = 255;
  }
  return image;
}

function dotPositions(count) {
  const points = [];
  while (points.length < count) {
    const x = center + (Math.random() - 0.5) * 168;
    const y = center + (Math.random() - 0.5) * 168;
    if (points.every(p => Math.hypot(p.x - x, p.y - y) >= 13)) points.push({x, y});
  }
  return points;
}

function countSlider() {
  const label = document.createElement('label');
  label.style.display = 'grid';
  label.style.justifyItems = 'center';
  label.style.width = 'min(90%, 280px)';
  label.style.margin = 'auto';
  label.style.color = '#183749';
  label.textContent = 'Your count';
  const count = document.createElement('strong');
  count.style.fontSize = '2rem';
  count.setAttribute('aria-hidden', 'true');
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '1';
  slider.max = '15';
  slider.step = '1';
  slider.value = String(1 + Math.floor(Math.random() * 15));
  slider.setAttribute('aria-label', 'Number of dots, from 1 to 15');
  slider.style.width = '100%';
  slider.style.minHeight = '44px';
  slider.style.accentColor = '#126578';
  count.textContent = slider.value;
  slider.addEventListener('input', () => { count.textContent = slider.value; });
  label.append(count, slider);
  return {label, slider};
}

async function enumeration(ctx) {
  const canvas = makeField('Dot display');
  const g = canvas.getContext('2d');
  const noise = noiseMask(g);
  const counts = shuffled([5, 6, 7, 8, 9]).concat(shuffled([5, 6, 7, 8, 9]));
  let exact = 0;
  let totalError = 0;
  for (const [i, count] of counts.entries()) {
    const points = dotPositions(count);
    ctx.progress(i + 1, counts.length);
    ctx.prompt('Look at the center.');
    ctx.show(canvas);
    clear(g);
    cross(g);
    await ctx.wait(1000);
    await ctx.frame();
    clear(g);
    g.fillStyle = 'white';
    for (const p of points) {
      g.beginPath();
      g.arc(p.x, p.y, 6, 0, Math.PI * 2);
      g.fill();
    }
    await ctx.wait(50);
    g.putImageData(noise, 0, 0);
    await ctx.wait(1000);
    const {label, slider} = countSlider();
    ctx.prompt('How many dots did you see?');
    ctx.show(label);
    const response = ctx.choose([{value: 'confirm', label: 'Confirm count', key: 'Enter'}]);
    slider.focus({preventScroll: true});
    const {rtMs} = await response;
    const answer = Number(slider.value);
    const error = Math.abs(answer - count);
    totalError += error;
    if (error === 0) exact++;
    ctx.record({trial: i + 1, target: count, response: answer, correct: error === 0, absoluteError: error, rtMs});
  }
  ctx.summary([{label: 'Exact counts', value: `${exact} / ${counts.length}`},
    {label: 'Mean absolute error', value: `${(totalError / counts.length).toFixed(1)} dots`}]);
}

function digitBlock(go) {
  const fillers = shuffled([1, 2, 4, 5, 6, 8, 9]);
  const afterCue = go ? 3 : fillers.pop();
  if (!go) fillers.push(3);
  const digits = shuffled(fillers);
  const cuePosition = Math.floor(Math.random() * (digits.length + 1));
  digits.splice(cuePosition, 0, 7, afterCue);
  return digits;
}

async function goNoGo(ctx) {
  const canvas = makeField('Digit stream');
  const g = canvas.getContext('2d');
  const conditions = shuffled([true, true, true, false, false, false]);
  let hits = 0;
  let falseAlarms = 0;
  let otherPresses = 0;
  ctx.show(canvas);
  ctx.prompt('Respond only to a 3 immediately after a 7.');
  clear(g);
  cross(g);
  await ctx.wait(1000);
  for (const [index, go] of conditions.entries()) {
    ctx.progress(index + 1, conditions.length);
    const digits = digitBlock(go);
    let cuedResult;
    let offCue = 0;
    for (const [i, digit] of digits.entries()) {
      await ctx.frame();
      clear(g);
      g.fillStyle = 'white';
      g.font = '600 44px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(digit), center, center);
      const onset = ctx.now();
      const response = ctx.choose([{value: 'go', label: 'Respond (J)', key: 'j'}], {timeout: 1000});
      const blankAfterFlash = async () => {
        await ctx.wait(50);
        clear(g);
        await ctx.wait(Math.max(0, 1000 - (ctx.now() - onset)));
      };
      const [{value, rtMs}] = await Promise.all([response, blankAfterFlash()]);
      const pressed = value === 'go';
      if (digits[i - 1] === 7) {
        if (go && pressed) hits++;
        if (!go && pressed) falseAlarms++;
        cuedResult = {trial: index + 1, condition: go ? 'go' : 'no-go', target: digit, response: pressed ? 'press' : 'withhold', correct: pressed === go, rtMs};
      } else if (pressed) {
        offCue++;
      }
    }
    otherPresses += offCue;
    ctx.record({...cuedResult, digits, offCuePresses: offCue});
  }
  ctx.summary([{label: 'Targets detected', value: `${hits} / 3`},
    {label: 'Cued false alarms', value: `${falseAlarms} / 3`},
    {label: 'Other presses', value: String(otherPresses)}]);
}

const quadrants = ['Upper left', 'Upper right', 'Lower left', 'Lower right'];

function makeGabor(g, contrast) {
  const width = 66;
  const image = g.createImageData(width, width);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - (width - 1) / 2) / 18;
      const dy = (y - (width - 1) / 2) / 18;
      const envelope = Math.exp(-(dx * dx + dy * dy) / (2 * 0.7 ** 2));
      const value = Math.round(128 + contrast * 127 * envelope * Math.cos(2 * Math.PI * 2.2 * dx));
      const i = 4 * (y * width + x);
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  return image;
}

async function loadBlindness(ctx) {
  const canvas = makeField('Central cross and four striped patches');
  const g = canvas.getContext('2d');
  const strong = makeGabor(g, 0.8);
  const weak = makeGabor(g, 0.4);
  const conditions = shuffled(['near', 'far'].flatMap(distance =>
    shuffled(['horizontal', 'vertical', 'horizontal', 'vertical']).map((axis, target) => ({distance, axis, target}))));
  const scores = {near: {valid: 0, hits: 0}, far: {valid: 0, hits: 0}};
  ctx.show(canvas);
  for (const [i, {distance, axis, target}] of conditions.entries()) {
    ctx.progress(i + 1, conditions.length);
    ctx.prompt('Look at the center. Notice the cross and the stripes.');
    clear(g);
    cross(g);
    await ctx.wait(1000);
    await ctx.frame();
    clear(g);
    cross(g, axis === 'horizontal' ? 12 : 9, axis === 'vertical' ? 12 : 9);
    const offset = Math.round((distance === 'near' ? 54 : 108) / Math.SQRT2 + strong.width / 2);
    for (let q = 0; q < 4; q++) {
      const x = center + (q % 2 ? offset : -offset) - strong.width / 2;
      const y = center + (q < 2 ? -offset : offset) - strong.height / 2;
      g.putImageData(q === target ? strong : weak, x, y);
    }
    await ctx.wait(50);
    clear(g);
    await ctx.wait(1900);
    ctx.prompt('Which arm of the central cross was longer?');
    const central = await ctx.choose([{value: 'horizontal', label: 'Horizontal (H)', key: 'h'}, {value: 'vertical', label: 'Vertical (V)', key: 'v'}]);
    ctx.prompt('Which corner held the strongest stripes?');
    const peripheral = await ctx.choose(quadrants.map((label, q) => ({value: String(q), label: `${q + 1} · ${label}`, key: String(q + 1)})));
    const centralCorrect = central.value === axis;
    const positionCorrect = Number(peripheral.value) === target;
    if (centralCorrect) {
      scores[distance].valid++;
      if (positionCorrect) scores[distance].hits++;
    }
    ctx.record({trial: i + 1, distance, axis, centralResponse: central.value, centralCorrect, centralRtMs: central.rtMs,
      target: quadrants[target], response: quadrants[Number(peripheral.value)], correct: centralCorrect ? positionCorrect : null, rtMs: peripheral.rtMs});
  }
  const results = ['near', 'far'].map(distance => {
    const {hits, valid} = scores[distance];
    return {label: `${distance === 'near' ? 'Near' : 'Far'} matches · valid trials`, value: valid ? `${hits} / ${valid}` : 'No valid trials'};
  });
  ctx.summary([{label: 'Central judgments correct', value: `${scores.near.valid + scores.far.valid} / ${conditions.length}`}, ...results]);
}

export const attentionTasks = [
  {
    id: 'enumeration', title: 'Enumeration', group: 'Visual attention', duration: '1 min',
    description: 'Estimate a set of dots from a single glimpse.',
    instructions: 'Look at the cross. White dots will flash, followed by visual noise. Set the slider to your count, then confirm. Use touch or the arrow keys and Enter.',
    protocol: 'Ten trials sample counts of five to nine twice each. A 50 ms dot display is followed by a one-second noise mask. Display size is relative to your screen.',
    run: enumeration
  },
  {
    id: 'go-no-go', title: 'Go / No-go', group: 'Executive attention', duration: '1 min',
    description: 'Follow a digit stream and respond to one specific pair.',
    instructions: 'Watch the digits. Tap Respond or press J when a 3 immediately follows a 7. For every other digit, wait. Count the pair in order: 7 then 3.',
    protocol: 'Six nine-digit blocks include three go and three no-go cues. Each digit flashes for 50 ms with a one-second response window. Cued responses and other presses are counted separately.',
    run: goNoGo
  },
  {
    id: 'load-blindness', title: 'Load-induced blindness', group: 'Visual attention', duration: '1–2 min',
    description: 'Judge a central cross while noticing stripes at the edges.',
    instructions: 'Keep your eyes on the cross. It will change while four striped patches flash. Choose the longer arm, then the corner with the strongest stripes. Use touch, or H / V followed by 1–4.',
    protocol: 'Eight brief displays balance near and far patches and all four corners. Each 50 ms display is followed by a 1.9-second blank. Only correct central judgments count toward the stripe score. Sizes are screen-relative.',
    run: loadBlindness
  }
];
