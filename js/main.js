// Screens, keys and the game loop.

import { COUNTDOWN_MS, ENGINE_VERSION, GOAL_LINES, KEYS, SETTINGS } from './config.js';
import * as draw from './draw.js';
import { CCW, CW, HARD, HOLD, LEFT, LEFT_CHARGED, LEFT_UP, RIGHT, RIGHT_CHARGED, RIGHT_UP, SOFT, SOFT_UP, createGame } from './engine.js';
import * as model from './model.js';
import { DEFAULTS, bind, canBind, keyName, parseSetting, readKeys, readSettings } from './settings.js';
import * as stats from './stats.js';
import * as store from './store.js';

const { formatTime } = stats;
const { NOT_YET } = model;
const $ = (id) => document.getElementById(id);

/** @type {'main' | 'countdown' | 'playing' | 'paused' | 'results' | 'stats' | 'replay'} */
let screen = 'main';
const is = (...names) => names.includes(screen);
const cameFrom = {}; // what opened Stats or a replay
let run = null; // at is 0 until the timer starts, and zero is when it read 0
let countEnd, replay;

let runs = [];
let watchable = new Set(); // runs with a replay this engine can play

/** Saves a small value. An old or damaged one reads as null. */
const keep = (name, value) => { try { localStorage.setItem(`better-sprint-${name}`, JSON.stringify(value)); } catch { /* blocked */ } };
const kept = (name) => { try { return JSON.parse(localStorage.getItem(`better-sprint-${name}`)); } catch { return null; } };

let target = Number(kept('target')) || null; // null follows the PB
let settings = readSettings(kept('settings'));

let known; // kept until the runs change
function past() {
  if (known) return known;
  const counted = stats.countedRuns(runs);
  const logs = counted.map((r) => Math.log(r.ms));
  return known = { counted, logs, best: stats.bestRun(counted), next: model.predict(logs) };
}
const currentTarget = () => target ?? (past().best && stats.defaultTarget(past().best.ms));

const jobs = []; // wait until the next frame is on screen
const runJobs = () => { while (jobs.length) jobs.shift()(); };
function afterPaint(job) {
  jobs.push(job);
  requestAnimationFrame(() => setTimeout(runJobs));
}

// --- screens ---

function show(name) {
  screen = name;
  const inGame = is('countdown', 'playing', 'replay');
  for (const main of document.querySelectorAll('main')) main.hidden = main.id !== (inGame ? 'game' : name);
  $('back').hidden = is('main', 'countdown', 'playing');
  $('controls').hidden = !is('replay');
  document.activeElement.blur(); // so Space and Enter can't press a hidden button
  if (inGame) fitGame();
}

/** Esc, and the back button. */
function back() {
  const from = cameFrom[screen];
  if (is('playing')) {
    run.game.releaseAll(run.game.now);
    run.paused = true;
  }
  if (is('playing', 'countdown') && run.at) show('paused');
  else if (from && from !== 'main') show(from);
  else {
    abandon();
    show('main');
  }
}

// --- playing ---

const clock = (t) => Math.floor(t - run.zero);

function start(t) {
  abandon();
  run = { game: createGame(crypto.getRandomValues(new Uint32Array(1))[0], settings), at: 0, paused: false };
  countDown(t);
}

function countDown(t) {
  countEnd = t + COUNTDOWN_MS;
  show('countdown');
}

function sync(t) {
  if (is('countdown') && t >= countEnd) {
    run.at ||= Date.now();
    run.zero = countEnd - run.game.now;
    screen = 'playing';
    drawn = {};
    for (const key of held) run.game.input(run.game.now, inputs[key][2]);
  }
  if (!is('playing')) return;
  run.game.advance(clock(t));
  if (run.game.over) finish();
}

function press(t, code) {
  run.game.input(clock(t), code);
  sync(t);
}

/** Drops the current run. It's recorded if its timer had started. */
function abandon() {
  const old = run;
  run = null;
  if (old?.at) afterPaint(() => record(old));
}

function record(old) {
  const saved = stats.toRun(old);
  const { at, game: { seed, rules, inputs } } = old;
  const won = saved.end === 'finished';
  runs.push(saved);
  known = null;
  store.save(saved, won && { at, version: ENGINE_VERSION, seed, rules, inputs: Uint32Array.from(inputs) }).then(() => {
    if (won) watchable.add(at);
    $('replayable').hidden = !won;
    $('watch').value = at;
  }, notSaving);
  return saved;
}
const notSaving = () => { $('unsaved').hidden = false; };

/** Shows the time now, and the rest in the next frame. */
function finish() {
  const old = run;
  const { over, now, lines } = run.game;
  const won = over === 'finished';
  run = null;
  $('final').textContent = won ? formatTime(now) : 'Topped out';
  $('final').className = '';
  $('facts').textContent = '';
  $('replayable').hidden = true;
  show('results');
  afterPaint(() => {
    const { best, next } = past(); // from before this run
    const saved = record(old);
    const facts = [`${stats.pps(saved).toFixed(2)} PPS`, plural(saved.faults, 'finesse fault')];
    if (won) {
      const gap = best ? saved.ms - best.ms : 0;
      if (next) facts.unshift(`predicted ${formatTime(next.low)} to ${formatTime(next.high)}`);
      facts.unshift(saved.paused ? 'Paused, so it isn’t counted'
        : !best ? 'First counted run'
        : gap < 0 ? `New PB by ${formatTime(-gap)}` : `PB ${formatTime(best.ms)} (+${formatTime(gap)})`);
      if (gap < 0 && !saved.paused) $('final').className = 'best';
    } else facts.unshift(plural(lines, 'line'));
    $('facts').textContent = facts.join(' · ');
  });
}

// --- keys ---

// What each action sends when pressed, let go, and already down when the timer starts.
const SENDS = {
  left: [LEFT, LEFT_UP, LEFT_CHARGED], right: [RIGHT, RIGHT_UP, RIGHT_CHARGED], soft: [SOFT, SOFT_UP, SOFT],
  hard: [HARD], cw: [CW], ccw: [CCW], hold: [HOLD],
};
const held = new Set(); // keys down that can be held, oldest first
let keys, inputs; // the key of each action, and what each key sends

function useKeys(next) {
  keys = next;
  inputs = Object.fromEntries(Object.entries(keys).map(([action, code]) => [code, SENDS[action]]));
  held.clear();
}
useKeys(readKeys(kept('keys')));
const isBound = (name) => `${name}Left` in inputs || `${name}Right` in inputs;

function letGo(t) {
  held.clear();
  sync(t);
  run?.game.releaseAll(run.game.now);
}

addEventListener('keydown', (e) => {
  const { code, timeStamp: t, target: { tagName } } = e;
  if (listening) return rebind(e);
  if (e.key === 'Meta') letGo(t); // macOS doesn't report releases while Cmd is down
  const inRun = is('playing', 'countdown');
  // Ctrl and Alt make browser shortcuts, unless they're game keys.
  if (e.metaKey || (e.ctrlKey && !(inRun && isBound('Control'))) || (e.altKey && !(inRun && isBound('Alt')))) return;
  if (tagName === 'INPUT' && code !== 'Escape' && !(code === 'Enter' && is('main'))) return;
  if (['BUTTON', 'SUMMARY'].includes(tagName) && code === 'Enter') return;
  const sends = inputs[code];
  if (sends && inRun) e.preventDefault(); // no scrolling
  if (e.repeat) return;
  sync(t);
  if (sends?.[1]) held.add(code);
  const ready = is('main', 'results');
  if (sends && inRun) { // game keys win during a run, and R, S and Enter elsewhere
    if (is('playing')) press(t, sends[0]);
  } else if (code === 'Escape' || (code === 'KeyS' && is('stats'))) back();
  else if (code === 'KeyS' && ready) showStats();
  else if (code === 'Enter' && is('paused')) countDown(t);
  else if ((code === 'Enter' && ready) || (code === 'KeyR' && !is('stats', 'replay'))) start(t);
});

addEventListener('keyup', ({ code, timeStamp }) => {
  held.delete(code);
  sync(timeStamp);
  if (is('playing') && inputs[code]?.[1]) press(timeStamp, inputs[code][1]);
});

addEventListener('blur', ({ timeStamp }) => {
  letGo(timeStamp);
  if (is('playing', 'countdown')) back();
});

// A closing tab may not finish writing to IndexedDB.
addEventListener('pagehide', () => {
  runJobs();
  if (run?.at) store.stash(stats.toRun(run));
});
addEventListener('visibilitychange', runJobs); // a hidden tab draws no frames

$('back').onclick = back;
$('start').onclick = (e) => start(e.timeStamp);
$('resume').onclick = (e) => countDown(e.timeStamp);

// --- settings and controls ---

const ACTION_NAMES = { left: 'Move left', right: 'Move right', soft: 'Soft drop', hard: 'Hard drop', cw: 'Rotate clockwise', ccw: 'Rotate counterclockwise', hold: 'Hold' };
const RESET = '<button name="reset">Reset</button>';
let listening = null; // the action waiting for its new key

$('settings').innerHTML = Object.entries(SETTINGS).map(([key, { name, most, unit }]) => (
  `<label>${name}<input type="number" name="${key}" min="0" max="${most}"><small>${unit}</small></label>`)).join('') + RESET;
$('keys').innerHTML = Object.entries(ACTION_NAMES).map(([action, name]) => `<button name="${action}">${name} <kbd></kbd></button>`).join('') + RESET;

function showSettings() {
  for (const input of $('settings').querySelectorAll('input')) input.value = settings[input.name];
}
function showKeys() {
  for (const button of $('keys').querySelectorAll('button:not([name="reset"])')) {
    button.ariaPressed = button.name === listening;
    button.lastChild.textContent = button.name === listening ? 'Press a key' : keyName(keys[button.name]);
  }
}
showSettings();
showKeys();

// Saved on every keystroke, so Enter can start from inside a field.
$('settings').oninput = ({ target: { name, value } }) => {
  settings = { ...settings, [name]: parseSetting(name, value) ?? settings[name] };
  keep('settings', settings);
};
$('settings').onchange = showSettings; // shows what was kept

function rebind(e) {
  if (e.metaKey) return; // a browser shortcut
  e.preventDefault();
  if (e.repeat || !(e.code === 'Escape' || canBind(e.code))) return;
  if (e.code !== 'Escape') {
    useKeys(bind(keys, listening, e.code));
    keep('keys', keys);
  }
  listening = null;
  showKeys();
}

$('main').onclick = ({ target, detail }) => {
  const button = target.closest('button, summary');
  if (button && detail) button.blur(); // after a mouse click, Enter starts
  const inKeys = button?.parentElement === $('keys');
  listening = inKeys && button.name !== 'reset' && button.name !== listening ? button.name : null;
  if (listening) button.blur(); // or Space would press it again
  if (button?.name === 'reset') {
    if (inKeys) useKeys(KEYS);
    else settings = DEFAULTS;
    keep('keys', keys);
    keep('settings', settings);
    showSettings();
  }
  showKeys();
};

// --- loop ---

let frame;
const wake = () => { frame ??= requestAnimationFrame(loop); };

/** Runs only during a countdown, run or replay. */
function loop(now) {
  frame = null;
  if ($('game').hidden) return;
  if (is('replay')) {
    if (replay.playing) playReplay(now);
    drawGame(replay.game);
  } else {
    sync(now);
    if (!run) return;
    drawGame(run.game, is('countdown') ? now - countEnd : undefined);
    wake();
  }
}

let drawn = {}; // what's on screen
function fitGame() {
  draw.resize();
  drawn = {};
  wake();
}
addEventListener('resize', () => { if (!$('game').hidden) fitGame(); });

function write(id, text) {
  if (drawn[id] !== text) $(id).textContent = drawn[id] = text;
}

/** Draws what changed. A time below 0 is a countdown. */
function drawGame(game, time = game.now) {
  const opening = run?.at === 0; // the first piece is still in the queue
  if (drawn.changes !== game.changes) draw.drawBoard(game, !opening);
  if (drawn.spawns !== game.spawns) {
    draw.drawHold(game.hold);
    draw.drawNext((opening ? [game.piece.type, ...game.queue] : game.queue).slice(0, game.rules.next));
  }
  drawn.changes = game.changes;
  drawn.spawns = game.spawns;
  write('lines', Math.max(0, GOAL_LINES - game.lines)); // the last clear can overshoot
  write('pieces', game.pieces);
  write('pps', stats.pps({ pieces: game.pieces, ms: game.now }).toFixed(2));
  write('time', time < 0 ? `−${formatTime(-time)}` : formatTime(time));
}

// --- replays ---

async function watch({ value }) {
  const from = screen;
  const saved = await store.getReplay(Number(value));
  if (screen !== from) return; // left while it loaded
  cameFrom.replay = from;
  replay = saved;
  setSpeed(1);
  restart();
  show('replay');
}

function restart() {
  Object.assign(replay, { game: createGame(replay.seed, replay.rules), used: 0, time: 0 });
  drawn = {};
  setPlaying(true);
}

function setPlaying(playing) {
  replay.playing = playing;
  replay.last = null;
  $('play').textContent = playing ? 'Pause' : 'Play';
  wake();
}

function setSpeed(speed) {
  replay.speed = speed;
  for (const button of $('speeds').children) button.ariaPressed = Number(button.value) === speed;
}

function playReplay(now) {
  const { game, inputs } = replay;
  // Capped, so a hidden tab doesn't jump ahead.
  replay.time += Math.min(now - (replay.last ?? now), 100) * replay.speed;
  replay.last = now;
  for (; inputs[replay.used] >>> 4 <= replay.time && replay.used < inputs.length; replay.used++) {
    game.input(inputs[replay.used] >>> 4, inputs[replay.used] & 15);
  }
  game.advance(Math.floor(replay.time));
  if (game.over) setPlaying(false);
  else wake();
}

$('watch').onclick = (e) => watch(e.target);
$('play').onclick = () => (replay.game.over ? restart() : setPlaying(!replay.playing));
$('speeds').onclick = (e) => { if (e.target.value) setSpeed(Number(e.target.value)); };

// --- stats ---

// This markup is only numbers, dates and fixed text.
const ENDS = { abandoned: 'Abandoned', toppedOut: 'Topped out' };
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
let listed;

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const percent = (share) => (share === undefined ? NOT_YET : share === null ? '–' : `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`);
const table = (rows, head) => `<table>${head ? `<tr><th>${head.join('<th>')}` : ''}${rows.map((row) => `<tr><td>${row.join('<td>')}`).join('')}</table>`;
const section = (title, body) => `<h2>${title}</h2><div class="panel">${body}</div>`;

function showStats() {
  cameFrom.stats = screen;
  listed = 100;
  show('stats');
  renderStats();
  $('stats').scrollTop = 0;
}

function renderStats() {
  const { counted, best } = past();
  const { today, session } = stats.current(runs);
  const withCount = (list) => `${formatTime(stats.averages(list).ms)}<br><small>${plural(list.length, 'run')}</small>`;
  const ended = (end) => [ENDS[end], ...[runs, runs.slice(-50)].map((list) => percent(stats.rate(list, end)))];
  const splits = stats.averages(counted.slice(-20)).segments;
  const last = stats.averages(counted.slice(-10));
  const before = stats.averages(counted.slice(-20, -10));
  const compare = (name, key, digits) => [name, ...[last, before].map((a) => a[key]?.toFixed(digits) ?? '–')];

  $('stats').innerHTML = section('Summary', table(
    [[`<b>${formatTime(best?.ms ?? null)}</b>`, formatTime(last.ms), withCount(today), withCount(session), runs.filter((r) => r.end === 'finished').length]],
    ['PB', 'Last 10', 'Today', 'This session', 'Finished runs']))
  + section('Completion', table(
    [ended('abandoned'), ended('toppedOut')],
    ['', `All ${plural(runs.length, 'start')}`, 'Last 50']))
  + section('Target', `<label>Go under <input id="target" autocomplete="off"></label><div id="odds"></div>`)
  + section('Times', counted.length < 2 ? NOT_YET : `<p class="legend">Runs · <b>PB</b> · <span>10-run average</span></p>${draw.trendChart(stats.trend(counted).slice(-1000))}`)
  + section('Splits', !best ? NOT_YET : table(
    stats.segments(best).map((pb, i) => [`${i * 10 + 1}–${i * 10 + 10}`, formatTime(splits[i]), formatTime(pb)]),
    ['Lines', 'Last 20 runs', 'PB']))
  + section('Efficiency', table(
    [compare('PPS', 'pps', 2), compare('Pieces', 'pieces', 1), compare('Keys per piece', 'keys', 2), compare('Finesse faults', 'faults', 1)],
    ['', 'Last 10', '10 before']))
  + section('Runs', '<div id="runs"></div>')
  + `<details><summary>Model</summary><div class="panel" id="model"></div></details>`
  + section('Data', `<button name="export">Export</button> <button name="import">Import</button><input type="file" id="file" accept=".json" hidden>
    <p id="status" role="status">Clearing site data erases your runs, so keep a backup.</p>`);
  renderTarget();
  renderRuns();
}

function renderTarget() {
  const { counted, logs, next } = past();
  const goal = currentTarget();
  const { pps, pieces } = stats.averages(counted.slice(-10));
  const odds = next ? model.chances(next, goal, stats.rate(runs.slice(-50), 'finished')) : {};
  const typical = model.runsUntilTypical(logs, goal);
  $('target').value = target ? formatTime(target) : '';
  $('target').placeholder = goal ? formatTime(goal) : '';
  $('odds').innerHTML = table([
    ['Chance if you finish', percent(odds.ifFinished)],
    ['Chance per start', percent(odds.perStart)],
    ['Chance within 10 starts', percent(odds.within10)],
    ['Starts for a 50% chance', next ? odds.startsForHalf ?? 'Out of reach at current form' : NOT_YET],
    ['PPS needed', goal && pps ? `${(pieces / goal * 1000).toFixed(2)}, now ${pps.toFixed(2)}` : NOT_YET],
    ['Runs until it’s your typical time', typical.message ?? typical.runs.toLocaleString()],
  ]);
}

function renderRuns() {
  const played = runs.filter((r) => r.end !== 'abandoned');
  const rows = played.slice(-listed).reverse().map((r) => [
    dates.format(r.at),
    r.end === 'finished' ? formatTime(r.ms) + (r.paused ? ', paused' : '') : `${ENDS[r.end]}, ${plural(r.lines, 'line')}`,
    (watchable.has(r.at) ? `<button name="watch" value="${r.at}">Watch</button> ` : '') + `<button name="delete" value="${r.at}">Delete</button>`,
  ]);
  $('runs').innerHTML = table(rows) + (played.length > listed ? '<button name="more">Show more</button>' : '');
}

function renderModel() {
  const { logs, next } = past();
  if (!next?.tests) return `The learning curve needs ${model.MIN_CURVE_RUNS} counted runs. You have ${logs.length}.`;
  const { curve: { a, b }, tests, method } = next;
  const row = (name, key) => [name + (key === method ? ' (in use)' : ''), `${(tests[key].error * 100).toFixed(1)}%`, percent(tests[key].inside)];
  return `<p>ln(seconds) = ${(a - Math.log(1000)).toFixed(3)} ${b < 0 ? '−' : '+'} ${Math.abs(b).toFixed(4)} · ln(run number)</p>
    ${table([row('Learning curve', 'curve'), row('Recent average', 'recent')], [`Last ${tests.curve.tested} runs`, 'Average error', 'Inside 80% range'])}`;
}

const ACTIONS = {
  watch,
  more: () => renderRuns(listed += 100),
  async delete(button) {
    const sure = button.textContent === 'Sure?';
    button.textContent = 'Sure?';
    setTimeout(() => { button.textContent = 'Delete'; }, 3000);
    if (!sure) return;
    const at = Number(button.value);
    await store.remove(at).catch(notSaving);
    runs = runs.filter((r) => r.at !== at);
    known = null;
    renderStats();
  },
  async export() {
    const text = store.writeBackup(target, runs, await store.allReplays().catch(() => []));
    const href = URL.createObjectURL(new Blob([text]));
    Object.assign(document.createElement('a'), { href, download: 'better-sprint.json' }).click();
  },
  import: () => $('file').click(),
};
$('stats').onclick = ({ target: button }) => ACTIONS[button.name]?.(button);

$('stats').onchange = async ({ target: input }) => {
  if (input.id === 'target') return setTarget(stats.parseTarget(input.value));
  const had = runs.length;
  let message;
  try {
    const data = store.readBackup(await input.files[0].text());
    await store.addMissing(data);
    await load();
    renderStats();
    if (!target) setTarget(data.target);
    message = `Added ${plural(runs.length - had, 'run')}.`;
  } catch (error) {
    message = error.message;
  }
  input.value = ''; // so the same file can be picked again
  $('status').textContent = message;
};

// Works out the model when it's opened. This event doesn't bubble.
$('stats').addEventListener('toggle', () => { $('model').innerHTML = renderModel(); }, true);

function setTarget(ms) {
  target = ms;
  keep('target', ms);
  renderTarget();
}

async function load() {
  runs = await store.allRuns();
  watchable = new Set(await store.replayKeys(ENGINE_VERSION));
  known = null;
}

await store.open().then(load).catch(notSaving);
