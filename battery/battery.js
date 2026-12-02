import {attentionTasks} from './attention.js';
import {executiveTasks} from './executive.js';
import {memorabilityTasks} from './memorability.js';

const tasks = new Map([...attentionTasks, ...executiveTasks, ...memorabilityTasks].map(task => [task.id, task]));
const catalogOrder = ['enumeration', 'tracking-2d', 'load-blindness', 'go-no-go', 'task-switching', 'working-memory', 'memorability'];
const symbols = ['∷', '◎', '⊹', '7·3', '⇄', '▦', '⌂'];
const source = 'https://github.com/flowersteam/cognitive-testbattery/tree/58ba32fa8b582bedac65ef1c037c9974303dbf5c';
const storagePrefix = 'focuslab.battery.v1.';
const main = document.querySelector('#workspace');
const unsaved = new Map();
let active = null;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function link(text, href, className) {
  const node = element('a', text, className);
  node.href = href;
  return node;
}
function button(text, action, primary = false) {
  const node = element('button', text, primary ? 'action primary' : 'action');
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function heading(text) {
  document.title = text + ' · Focus Lab';
  return element('h1', text);
}
function back() { return link('← All tests', '#tests', 'back'); }
function save(result) {
  try {
    localStorage.setItem(storagePrefix + result.id, JSON.stringify(result));
    unsaved.delete(result.id);
    return true;
  } catch {
    unsaved.set(result.id, result);
    return false;
  }
}
function read(id) {
  if (unsaved.has(id)) return unsaved.get(id);
  try {
    const r = JSON.parse(localStorage.getItem(storagePrefix + id));
    if (r && r.id === id && tasks.has(r.taskId) && Array.isArray(r.trials) && Array.isArray(r.metrics)) return r;
  } catch { /* An unreadable record must not prevent opening other exercises. */ }
  return null;
}
function records() {
  const ids = new Set(unsaved.keys());
  let available = true;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(storagePrefix)) ids.add(key.slice(storagePrefix.length));
    }
  } catch { available = false; }
  return {available, rows: Array.from(ids, read).filter(Boolean).sort((a, b) => b.completedAt.localeCompare(a.completedAt))};
}
function exportRecord(record) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], {type:'application/json'}));
  const a = link('', url);
  a.download = 'focuslab-' + record.taskId + '-' + record.id + '.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function catalog() {
  main.append(heading('Cognitive tests'), element('p', 'Choose a short exercise in attention or memory. Each one has its own instructions and score.', 'lead'));
  const list = element('div', null, 'library');
  catalogOrder.forEach((id, i) => {
    const task = tasks.get(id);
    const row = link('', '#task/' + id, 'task-row');
    const mark = element('span', symbols[i], 'symbol');
    mark.setAttribute('aria-hidden', 'true');
    const label = element('span');
    label.append(element('strong', task.title), element('small', task.description));
    row.append(mark, label, element('span', task.duration, 'row-end'));
    list.append(row);
  });
  main.append(list, element('p', 'Completed exercises are saved in this browser.', 'note'));
}
function instructions(task, notice) {
  main.replaceChildren(back(), heading(task.title), element('p', task.description, 'lead'));
  const box = element('section', null, 'panel');
  if (notice) {
    const status = element('p', notice);
    status.setAttribute('role', 'status');
    box.append(status);
  }
  box.append(element('h2', 'How to play'), element('p', task.instructions), element('p', task.protocol, 'note'));
  const start = button('Start exercise', () => run(task), true);
  start.id = 'start';
  box.append(start, element('p', task.duration + ' · Keep this tab open during the exercise.', 'note'));
  main.append(box);
}
function historyView() {
  main.append(heading('Practice history'), element('p', 'Open a session to review its scores and trial data.', 'lead'));
  const {rows, available} = records();
  if (!available) main.append(element('p', 'Browser storage is unavailable. You can download completed sessions from their result page.'));
  if (!rows.length) {
    const box = element('div', null, 'panel');
    box.append(element('h2', 'No completed exercises yet'), element('p', 'Finish one exercise to see its result here.'), link('Choose a test', '#tests', 'action primary'));
    main.append(box);
  }
  for (const row of rows) {
    const a = link('', '#result/' + row.id, 'history-row');
    const label = element('span');
    label.append(element('strong', tasks.get(row.taskId).title), element('small', new Date(row.completedAt).toLocaleString()));
    a.append(label, element('span', unsaved.has(row.id) ? 'Unsaved ›' : 'View ›', 'row-end'));
    main.append(a);
  }
}
function resultView(r) {
  if (!r) {
    main.append(heading('Result unavailable'), element('p', 'Results can be opened in the browser where you completed the exercise.'), link('View history', '#history', 'action'));
    return;
  }
  const task = tasks.get(r.taskId);
  main.append(link('← Practice history', '#history', 'back'), heading('Practice result'), element('p', task.title + ' · ' + new Date(r.completedAt).toLocaleString(), 'lead'));
  const box = element('div', null, 'panel');
  const metrics = element('dl', null, 'metrics');
  for (const metric of r.metrics) {
    const pair = element('div');
    pair.append(element('dt', metric.label), element('dd', metric.value));
    metrics.append(pair);
  }
  box.append(metrics);
  const actions = element('div', null, 'actions');
  if (unsaved.has(r.id)) {
    main.append(element('p', 'This result could not be saved in your browser. Download it before closing this tab, or retry saving.'));
    actions.append(button('Retry save', () => { save(r); render(); }));
  } else {
    box.append(element('p', 'Saved in this browser.', 'note'));
  }
  actions.append(link('Practice again', '#task/' + r.taskId, 'action primary'), link('Choose another test', '#tests', 'action'), button('Download trial data', () => exportRecord(r)));
  main.append(box, actions, element('p', task.protocol, 'note'));
}
function methods() {
  main.append(back(), heading('Methods and credits'), element('p', 'These short practice tasks adapt the Flowers Team’s open-source cognitive test battery. Interpret each score within its exercise and device.', 'lead'));
  main.append(element('h2', 'What changed'), element('p', 'Focus Lab shortens sessions, adds touch controls and fits stimuli to the available screen. Viewing distance, display refresh rate and input latency affect results. The exercises provide practice scores; clinical interpretation and comparisons with the study sample require a validated protocol.'));
  main.append(element('p', 'Scene recognition uses original interior illustrations and shorter long-interval repeats. Each task describes its timing and scoring before you begin.'));
  const list = element('ul');
  for (const [name, url] of [['Upstream battery and protocols', source], ['Adolphe et al. · research paper', 'https://doi.org/10.3389/fpsyg.2022.880375'], ['Flowers Team · MIT license', './LICENSE-flowersteam.txt'], ['Room illustrations · credits and terms', './scenes/CREDITS.txt']]) {
    const item = element('li');
    item.append(link(name, url));
    list.append(item);
  }
  main.append(list);
}
function interrupt(message) {
  if (!active) return;
  const {task, controller} = active;
  active = null;
  controller.abort();
  document.body.classList.remove('running');
  instructions(task, message);
}

// Each asynchronous display or input window owns its timer and its abort listener.
function cancellable(signal, setup) {
  return new Promise((resolve, reject) => {
    const error = () => new DOMException('Exercise interrupted', 'AbortError');
    if (signal.aborted) { reject(error()); return; }
    let cleanup = () => {};
    function finish() { signal.removeEventListener('abort', abort); cleanup(); }
    function abort() { finish(); reject(error()); }
    signal.addEventListener('abort', abort, {once:true});
    try { cleanup = setup(value => { finish(); resolve(value); }); }
    catch (err) { finish(); reject(err); }
  });
}
async function run(task) {
  if (active) return;
  const controller = new AbortController();
  const {signal} = controller;
  active = {task, controller};
  const startedAt = new Date().toISOString();
  const trials = [];
  let metrics = [];
  document.body.classList.add('running');
  main.replaceChildren();
  const head = element('div', null, 'session-head');
  const stop = button('End exercise', () => interrupt('Exercise ended. Start again when you are ready.'));
  stop.id = 'stop';
  head.append(heading(task.title), stop);
  const bar = element('progress', null, 'progress');
  bar.setAttribute('aria-label', 'Exercise progress');
  const count = element('span', '', 'count');
  const box = element('div', null, 'panel session-panel');
  const prompt = element('p', '', 'prompt');
  const stage = element('div', null, 'stage');
  const choices = element('div', null, 'choices');
  box.append(prompt, stage, choices);
  main.append(head, bar, count, box);
  main.focus({preventScroll:true});
  window.scrollTo(0, 0);
  const ctx = {
    stage, signal,
    now: () => performance.now(),
    show: content => { if (!signal.aborted) stage.replaceChildren(content); },
    prompt: text => { if (!signal.aborted) prompt.textContent = text; },
    progress: (current, total) => {
      if (signal.aborted) return;
      bar.max = total; bar.value = current;
      count.textContent = 'Trial ' + current + ' of ' + total;
    },
    record: row => { if (!signal.aborted) trials.push(row); },
    summary: rows => { if (!signal.aborted) metrics = rows; },
    wait: ms => cancellable(signal, done => {
      const timer = setTimeout(done, ms);
      return () => clearTimeout(timer);
    }),
    frame: () => cancellable(signal, done => {
      const frame = requestAnimationFrame(done);
      return () => cancelAnimationFrame(frame);
    }),
    choose: (options, {timeout} = {}) => cancellable(signal, done => {
      const began = performance.now();
      const input = new AbortController();
      const listen = {signal:input.signal};
      const respond = value => done({value, rtMs:Math.round(performance.now() - began)});
      choices.replaceChildren(...options.map(o => {
        const b = element('button', o.label);
        b.type = 'button';
        b.addEventListener('click', () => respond(o.value), listen);
        return b;
      }));
      document.addEventListener('keydown', event => {
        if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
        if ((event.key === 'Enter' || event.key === ' ') && event.target.closest?.('a,button')) return;
        const o = options.find(o => o.key != null && String(o.key).toLowerCase() === event.key.toLowerCase());
        if (o) { event.preventDefault(); respond(o.value); }
      }, listen);
      const timer = timeout == null ? null : setTimeout(() => done({value:null, rtMs:null}), timeout);
      return () => { clearTimeout(timer); input.abort(); choices.replaceChildren(); };
    }),
  };
  try {
    await task.run(ctx);
    if (signal.aborted) return;
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
    const record = {id, taskId:task.id, protocolVersion:'focuslab-practice-v1', source, startedAt, completedAt:new Date().toISOString(), metrics, trials};
    save(record);
    active = null;
    controller.abort();
    document.body.classList.remove('running');
    location.hash = 'result/' + id;
  } catch (err) {
    if (!signal.aborted) interrupt('The exercise could not finish. Check the page has loaded, then start again.');
  }
}

function render() {
  if (active) interrupt('');
  const [page, id] = location.hash.slice(1).split('/');
  const section = ['history', 'result'].includes(page) ? 'history' : page === 'method' ? 'method' : 'tests';
  for (const name of ['tests', 'history']) {
    const item = document.querySelector('#' + name + '-link');
    if (name === section) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  }
  main.replaceChildren();
  if (page === 'task' && tasks.has(id)) instructions(tasks.get(id));
  else if (page === 'result') resultView(read(id));
  else if (page === 'history') historyView();
  else if (page === 'method') methods();
  else catalog();
  main.focus({preventScroll:true});
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt('The tab was hidden. Restart the exercise for a complete timed session.'); });
window.addEventListener('pagehide', () => interrupt('You left the exercise. Start again when you are ready.'));
window.matchMedia('(orientation: portrait)').addEventListener('change', () => interrupt('Screen orientation changed. Restart with the screen in this position.'));
window.addEventListener('storage', () => { if (location.hash === '#history') render(); });
render();
