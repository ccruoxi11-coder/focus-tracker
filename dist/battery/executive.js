// Compact, local adaptations of flowersteam/cognitive-testbattery (see the battery credits).
function el(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function shuffle(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function button(className, label) {
  const item = el('button', className, label);
  item.type = 'button';
  return item;
}

// For both spatial tasks, confirmation avoids scoring incidental or incomplete taps.
function collectPositions(ctx, board, cells, count, ordered) {
  const view = el('div', 'ex-view');
  const controls = el('div', 'ex-controls');
  const status = el('span', 'ex-count');
  status.setAttribute('role', 'status');
  const undo = button('ex-action', 'Undo');
  const confirm = button('ex-action ex-confirm', 'Confirm');
  controls.append(status, undo, confirm);
  view.append(board, controls);
  ctx.show(view);
  const selected = [];
  const opened = ctx.now();

  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const options = {signal: listeners.signal};
    function finish() {
      listeners.abort();
      ctx.signal.removeEventListener('abort', cancel);
    }
    function cancel() {
      finish();
      reject(new DOMException('Practice ended', 'AbortError'));
    }
    function paint() {
      cells.forEach((cell, i) => {
        const position = selected.indexOf(i);
        cell.setAttribute('aria-pressed', String(position !== -1));
        if (ordered) {
          cell.textContent = position === -1 ? '' : String(position + 1);
          cell.setAttribute('aria-label', gridLabel(i) + (position === -1 ? '' : ', choice ' + (position + 1)));
        }
      });
      status.textContent = selected.length + ' of ' + count + ' selected';
      confirm.disabled = selected.length !== count;
      undo.disabled = selected.length === 0;
    }
    function select(i) {
      const position = selected.indexOf(i);
      if (position !== -1 && !ordered) selected.splice(position, 1);
      else if (position === -1 && selected.length < count) selected.push(i);
      paint();
    }
    cells.forEach((cell, i) => {
      cell.disabled = false;
      cell.addEventListener('click', () => select(i), options);
      if (ordered) cell.addEventListener('keydown', event => {
        const shifts = {ArrowUp: -4, ArrowDown: 4, ArrowLeft: -1, ArrowRight: 1};
        if (!(event.key in shifts)) return;
        event.preventDefault();
        const next = i + shifts[event.key];
        if (next < 0 || next >= 16) return;
        if (Math.abs(shifts[event.key]) === 1 && Math.floor(i / 4) !== Math.floor(next / 4)) return;
        cells[next].focus();
      }, options);
    });
    if (!ordered) document.addEventListener('keydown', event => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || !/^[0-9]$/.test(event.key)) return;
      event.preventDefault();
      select((Number(event.key) + 9) % 10);
    }, options);
    undo.addEventListener('click', () => { selected.pop(); paint(); }, options);
    confirm.addEventListener('click', () => {
      if (selected.length !== count) return;
      finish();
      resolve({indices: selected.slice(), rtMs: Math.round(ctx.now() - opened)});
    }, options);
    if (ctx.signal.aborted) return cancel();
    ctx.signal.addEventListener('abort', cancel, {once: true});
    paint();
  });
}

const discRadius = 0.05;
const flightSeconds = 8;
function reflect(value) {
  const range = 1 - 2 * discRadius;
  const period = 2 * range;
  const folded = (((value - discRadius) % period) + period) % period;
  return discRadius + Math.min(folded, period - folded);
}

function location(disc, t) {
  return [reflect(disc.x + t * disc.vx), reflect(disc.y + t * disc.vy)];
}

function makeDiscs(speed) {
  // Crossings are allowed during motion. Keep cue and response positions apart.
  const discs = [];
  while (discs.length < 10) {
    let best = null;
    let bestGap = -1;
    for (let attempt = 0; attempt < 160; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const disc = {
        x: discRadius + Math.random() * (1 - 2 * discRadius),
        y: discRadius + Math.random() * (1 - 2 * discRadius),
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed
      };
      const [endX, endY] = location(disc, flightSeconds);
      let gap = 2;
      for (const other of discs) {
        const [otherX, otherY] = location(other, flightSeconds);
        gap = Math.min(gap, Math.hypot(disc.x - other.x, disc.y - other.y), Math.hypot(endX - otherX, endY - otherY));
      }
      if (gap > bestGap) { best = disc; bestGap = gap; }
      if (gap >= 0.15) break;
    }
    discs.push(best);
  }
  return discs;
}

function placeDisc(node, disc, seconds) {
  const [x, y] = location(disc, seconds);
  node.style.left = (100 * x) + '%';
  node.style.top = (100 * y) + '%';
}

async function track(ctx) {
  const levels = shuffle([{ratio: 1, name: 'Slow'}, {ratio: 4, name: 'Medium'}, {ratio: 8, name: 'Fast'}]);
  let hits = 0;
  let perfect = 0;
  for (const [i, level] of levels.entries()) {
    const discs = makeDiscs(level.ratio / 12);
    const targets = shuffle(discs.map((_, id) => id)).slice(0, 5);
    const board = el('div', 'ex-track');
    const dots = discs.map((disc, id) => {
      const dot = el('span', 'ex-disc');
      dot.classList.toggle('ex-target', targets.includes(id));
      placeDisc(dot, disc, 0);
      board.append(dot);
      return dot;
    });
    ctx.progress(i + 1, levels.length);
    ctx.prompt('Remember the five ringed discs.');
    ctx.show(board);
    await ctx.frame();
    await ctx.wait(1000);
    ctx.prompt('Follow those five discs.');
    dots.forEach(dot => dot.classList.remove('ex-target'));
    const start = await ctx.frame();
    let elapsed = 0;
    while (elapsed < flightSeconds) {
      elapsed = Math.min(flightSeconds, ((await ctx.frame()) - start) / 1000);
      discs.forEach((disc, id) => placeDisc(dots[id], disc, elapsed));
    }
    const cells = discs.map((disc, id) => {
      const cell = button('ex-disc ex-pick', String(id + 1));
      cell.setAttribute('aria-label', 'Disc ' + (id + 1));
      placeDisc(cell, disc, flightSeconds);
      return cell;
    });
    board.replaceChildren(...cells);
    ctx.prompt('Select the five targets, then confirm.');
    const {indices, rtMs} = await collectPositions(ctx, board, cells, 5, false);
    const found = indices.filter(id => targets.includes(id)).length;
    hits += found;
    if (found === 5) perfect++;
    ctx.record({condition: level.name, fieldWidthsPerSecond: level.ratio / 12, targets, selected: indices, targetsFound: found, correct: found === 5, rtMs});
  }
  ctx.summary([{label: 'Targets found', value: hits + ' / 15'}, {label: 'All five found', value: perfect + ' / 3 rounds'}]);
}

const rules = {
  parity: {cue: 'Odd or even?', choices: ['Odd', 'Even']},
  magnitude: {cue: 'Below or above five?', choices: ['Below 5', 'Above 5']}
};
function average(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

async function switchRules(ctx) {
  const digits = [1, 2, 3, 4, 6, 7, 8, 9];
  const transitions = ['first', ...shuffle([...Array(8).fill('switch'), ...Array(8).fill('repeat')])];
  const sequence = [digits[Math.floor(Math.random() * digits.length)], ...shuffle(digits), ...shuffle(digits)];
  let rule = Math.random() < 0.5 ? 'parity' : 'magnitude';
  const times = {switch: [], repeat: []};
  const correctCount = {switch: 0, repeat: 0};
  for (const [i, transition] of transitions.entries()) {
    if (transition === 'switch') rule = rule === 'parity' ? 'magnitude' : 'parity';
    const digit = sequence[i];
    const {cue, choices} = rules[rule];
    const shape = el('div', 'ex-cue ex-' + rule);
    const symbol = el('span', 'ex-cue-digit');
    shape.append(symbol);
    ctx.progress(i + 1, sequence.length);
    ctx.prompt(cue);
    ctx.show(shape);
    await ctx.frame();
    await ctx.wait(650);
    symbol.textContent = String(digit);
    const {value, rtMs} = await ctx.choose(choices.map((label, index) => ({label, value: index === 0 ? 'left' : 'right', key: index === 0 ? 'f' : 'j'})), {timeout: 6000});
    const expected = (rule === 'parity' ? digit % 2 === 1 : digit < 5) ? 'left' : 'right';
    const correct = value === expected;
    ctx.record({rule, transition, digit, expected, response: value, rtMs, correct});
    if (transition !== 'first' && correct) {
      correctCount[transition]++;
      times[transition].push(rtMs);
    }
    ctx.show('');
    ctx.prompt('Next cue…');
    await ctx.wait(1000);
  }
  const switched = average(times.switch);
  const repeated = average(times.repeat);
  let cost = 'Insufficient correct trials';
  if (switched !== null && repeated !== null) cost = Math.round(switched - repeated) + ' ms';
  ctx.summary([{label: 'Rule changes correct', value: correctCount.switch + ' / 8'},
    {label: 'Rule repeats correct', value: correctCount.repeat + ' / 8'}, {label: 'Switch cost (mean correct times)', value: cost}]);
}

function gridLabel(id) {
  return 'Row ' + (1 + Math.floor(id / 4)) + ', column ' + (1 + id % 4);
}
async function spatialSpan(ctx) {
  const lengths = shuffle([4, 5, 6, 7, 8]);
  let longest = 0;
  let correctCount = 0;
  for (const [trial, length] of lengths.entries()) {
    const grid = el('div', 'ex-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Four by four location grid');
    const cells = Array.from({length: 16}, (_, id) => {
      const cell = button('ex-cell', '');
      cell.setAttribute('aria-label', gridLabel(id));
      cell.disabled = true;
      grid.append(cell);
      return cell;
    });
    const target = shuffle(cells.map((_, id) => id)).slice(0, length);
    ctx.progress(trial + 1, lengths.length);
    ctx.prompt('Watch the order of ' + length + ' flashes.');
    ctx.show(grid);
    await ctx.wait(1000);
    for (const id of target) {
      cells[id].classList.add('ex-lit');
      await ctx.wait(900);
      cells[id].classList.remove('ex-lit');
    }
    ctx.prompt('Repeat the order, then confirm.');
    const {indices, rtMs} = await collectPositions(ctx, grid, cells, length, true);
    const correct = indices.every((id, i) => id === target[i]);
    if (correct) { longest = Math.max(longest, length); correctCount++; }
    ctx.record({sequenceLength: length, target, response: indices, correct, rtMs});
  }
  ctx.summary([{label: 'Exact sequences', value: correctCount + ' / 5'}, {label: 'Longest correct this run', value: longest ? longest + ' locations' : 'None'}]);
}

export const executiveTasks = [
  {
    id: 'tracking-2d', title: '2D object tracking', group: 'Visual attention', duration: '1 min',
    description: 'Keep track of five discs while ten move across the field.',
    instructions: 'Memorize the five ringed discs. When the rings disappear, follow those five for eight seconds. Once the discs stop, tap the five you tracked and confirm. You can also toggle numbers 1–9 and 0 (disc 10) on your keyboard.',
    protocol: 'One round at each of three speeds. Motion is scaled to the field width for this screen, using the source speed ratio of 1:4:8.',
    run: track
  },
  {
    id: 'task-switching', title: 'Task switching', group: 'Executive attention', duration: '1–2 min',
    description: 'Use a changing cue to sort a digit by parity or size.',
    instructions: 'A blue diamond asks for odd (F) or even (J). A red square asks for below five (F) or above five (J). Answer as soon as the digit appears. Tap a response or use the matching key. Each digit stays up for up to six seconds.',
    protocol: 'Seventeen decisions include a starting trial, eight rule changes and eight repeats. Switch cost is the difference between mean correct response times on changes and repeats.',
    run: switchRules
  },
  {
    id: 'working-memory', title: 'Spatial working memory', group: 'Memory', duration: '1–2 min',
    description: 'Reproduce a sequence of flashes on a four-by-four grid.',
    instructions: 'Watch which squares light up, then tap those locations in the same order. Undo removes your last choice. With a keyboard, tab to the grid, use the arrow keys to move and Space or Enter to select. Confirm after entering the full sequence.',
    protocol: 'Five sequences cover lengths four through eight, in shuffled order. Each square lights up for 900 ms. A sequence counts when every position is correct and in order.',
    run: spatialSpan
  }
];
