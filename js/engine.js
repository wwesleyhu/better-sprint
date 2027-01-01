// Game rules. Pure, so the same seed and inputs always give the same run.
// Row 0 is the top hidden row.

import { GOAL_LINES } from './config.js';
import { DEFAULTS } from './settings.js';

export const WIDTH = 10;
export const HEIGHT = 22;
export const HIDDEN = 2; // rows above the visible board

// Replays store these numbers, so they can't be reordered.
export const LEFT = 0, LEFT_UP = 1, RIGHT = 2, RIGHT_UP = 3, SOFT = 4, SOFT_UP = 5,
  HARD = 6, CW = 7, CCW = 8, HOLD = 9, LEFT_CHARGED = 10, RIGHT_CHARGED = 11;

// Spawn cells as x, y pairs in a square box: I O T S Z J L.
const SPAWN = [
  [0, 1, 1, 1, 2, 1, 3, 1],
  [0, 0, 1, 0, 0, 1, 1, 1],
  [1, 0, 0, 1, 1, 1, 2, 1],
  [1, 0, 2, 0, 0, 1, 1, 1],
  [0, 0, 1, 0, 1, 1, 2, 1],
  [0, 0, 0, 1, 1, 1, 2, 1],
  [2, 0, 0, 1, 1, 1, 2, 1],
];
const SIZES = [4, 2, 3, 3, 3, 3, 3];
export const spawnX = (type) => (type === 1 ? 4 : 3);

/** SHAPES[type][rotation], clockwise from spawn. */
export const SHAPES = SPAWN.map((cells, type) => {
  const turn = (_, i, all) => (i % 2 ? all[i - 1] : SIZES[type] - 1 - all[i + 1]);
  const turns = [cells];
  while (turns.length < 4) turns.push(turns.at(-1).map(turn));
  return turns;
});

// SRS offsets by rotation, with y up. Kick i is OFFSETS[from][i] - OFFSETS[to][i].
const OFFSETS = [
  Array(5).fill([0, 0]),
  [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  Array(5).fill([0, 0]),
  [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
];
const OFFSETS_I = [
  [[0, 0], [-1, 0], [2, 0], [-1, 0], [2, 0]],
  [[0, 0], [1, 0], [1, 0], [1, 1], [1, -2]],
  [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, -1]],
  [[0, 0], [0, 0], [0, 0], [0, -2], [0, 1]],
];

/** True if the piece has room. Space above the top row is open. */
export function fits(board, type, rot, x, y) {
  const cells = SHAPES[type][rot];
  for (let i = 0; i < 8; i += 2) {
    const cx = x + cells[i];
    const cy = y + cells[i + 1];
    if (cx < 0 || cx >= WIDTH || cy >= HEIGHT || (cy >= 0 && board[cy * WIDTH + cx])) return false;
  }
  return true;
}

/** Turns a piece in place, trying each kick. dir is 1 or -1. */
export function rotate(board, piece, dir) {
  const to = (piece.rot + dir + 4) % 4;
  const offsets = piece.type ? OFFSETS : OFFSETS_I;
  const tests = piece.type === 1 ? 1 : 5; // O never kicks
  for (let i = 0; i < tests; i++) {
    const x = piece.x + offsets[piece.rot][i][0] - offsets[to][i][0];
    const y = piece.y - offsets[piece.rot][i][1] + offsets[to][i][1];
    if (fits(board, piece.type, to, x, y)) {
      Object.assign(piece, { rot: to, x, y });
      return true;
    }
  }
  return false;
}

/** mulberry32, from github.com/bryc/code (public domain). */
function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// The key behind each code, for keys that can be held.
const KEYS = [LEFT, LEFT, RIGHT, RIGHT, SOFT, SOFT, , , , , LEFT, RIGHT];

/** rules are the player's settings. They can't change during a run. */
export function createGame(seed, rules = DEFAULTS) {
  const random = mulberry32(seed);
  const g = {
    seed,
    rules,
    now: 0, // ms
    over: null, // 'finished' or 'toppedOut'
    board: new Uint8Array(WIDTH * HEIGHT), // 0 is empty, otherwise type + 1
    piece: {}, // type, rot, x and y
    queue: [],
    hold: -1,
    changes: 0, // to the board
    spawns: 0, // changes to hold or next
    held: new Set(), // LEFT, RIGHT, SOFT
    dir: 0, // -1, 0 or 1
    inputs: [], // time << 4 | code
    placed: [], // pieces, for finesse
    lines: 0, pieces: 0, presses: 0, holds: 0, longestGap: 0,
    clears: [0, 0, 0, 0],
    splits: [],
  };
  let chargedAt, softAt, fallAt, lockAt, lastLock;
  let turns, softUsed, holdUsed; // on this piece. turns counts moves and turns pressed.

  /** Simulates up to t, in whole ms. */
  function advance(t) {
    while (g.now < t && !g.over) step();
  }

  /** Simulates up to t, then applies one input. A late one counts from now. */
  function input(t, code) {
    advance(t);
    const key = KEYS[code];
    const release = [LEFT_UP, RIGHT_UP, SOFT_UP].includes(code);
    // Ignores pressing a held key, or releasing an idle one.
    if (g.over || (key !== undefined && g.held.has(key) !== release)) return;
    g.inputs.push((g.now << 4 | code) >>> 0);
    if (release) g.held.delete(key);
    else {
      g.presses++;
      if (key !== undefined) g.held.add(key);
    }

    const dir = key === LEFT ? -1 : 1;
    switch (code) {
      case LEFT: case RIGHT:
        turns++;
        go(dir);
        break;
      case LEFT_CHARGED: case RIGHT_CHARGED:
        turns++;
        g.dir = dir;
        chargedAt = g.now;
        break;
      case LEFT_UP: case RIGHT_UP:
        if (g.dir !== dir) break;
        if (g.held.has(LEFT) || g.held.has(RIGHT)) go(-dir);
        else g.dir = 0;
        break;
      case SOFT:
        softAt = g.now;
        break;
      case CW: case CCW:
        turns++;
        if (rotate(g.board, g.piece, code === CW ? 1 : -1)) moved();
        break;
      case HARD:
        fall();
        lock();
        return;
      case HOLD:
        swap();
        return;
    }
    applyHeld();
  }

  /** Lets go of every key. The idle direction goes first, so nothing moves. */
  function releaseAll(t) {
    for (const code of [g.dir < 0 ? RIGHT_UP : LEFT_UP, LEFT_UP, RIGHT_UP, SOFT_UP]) input(t, code);
  }

  /** One millisecond: charge DAS, slide, soft drop, gravity, lock. */
  function step() {
    g.now++;
    applyHeld();
    if (!canMove(0, 1)) {
      fallAt = g.now + rules.gravity;
      if (g.now >= lockAt) lock();
    } else if (g.now >= fallAt) {
      fallAt = g.now + rules.gravity;
      fall(rules.gravity ? 1 : HEIGHT);
    }
  }

  function applyHeld() {
    if (g.dir && g.now >= chargedAt) {
      while (shift(g.dir) && !rules.arr);
      if (rules.arr) chargedAt = g.now + rules.arr;
    }
    if (g.held.has(SOFT)) {
      softUsed = true;
      if (!rules.soft) fall(20); // not HEIGHT, which could change an old replay
      else if (g.now >= softAt) {
        softAt = g.now + rules.soft;
        fallAt = g.now + rules.gravity; // so gravity doesn't add to it
        fall(1);
      }
    }
  }

  function go(dir) {
    g.dir = dir;
    chargedAt = g.now + rules.das;
    shift(dir);
  }

  function shift(dir) {
    const open = canMove(dir, 0);
    if (open) {
      g.piece.x += dir;
      moved();
    }
    return open;
  }

  function fall(most = HEIGHT) {
    while (most-- && canMove(0, 1)) {
      g.piece.y++;
      moved();
    }
  }

  function canMove(dx, dy) {
    const { type, rot, x, y } = g.piece;
    return fits(g.board, type, rot, x + dx, y + dy);
  }

  /** Any move, turn or fall restarts the lock delay. */
  function moved() {
    lockAt = g.now + rules.lock;
    g.changes++;
  }

  /** Takes the next piece, leaving at least 6. */
  function draw() {
    if (g.queue.length < 7) {
      const bag = [0, 1, 2, 3, 4, 5, 6];
      for (let i = 6; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      g.queue.push(...bag);
    }
    return g.queue.shift();
  }

  function spawn(type) {
    Object.assign(g.piece, { type, rot: 0, x: spawnX(type), y: 0 });
    turns = 0;
    softUsed = holdUsed = false;
    fallAt = g.now + rules.gravity;
    moved();
    g.spawns++;
    if (canMove(0, 0)) applyHeld();
    else g.over = 'toppedOut';
  }

  function swap() {
    if (holdUsed) return;
    const back = g.hold;
    g.hold = g.piece.type;
    g.holds++;
    spawn(back < 0 ? draw() : back);
    holdUsed = true;
  }

  function lock() {
    const { type, rot, x, y } = g.piece;
    const cells = SHAPES[type][rot];
    let visible = false;
    for (let i = 0; i < 8; i += 2) {
      const cy = y + cells[i + 1];
      if (cy >= 0) g.board[cy * WIDTH + x + cells[i]] = type + 1;
      if (cy >= HIDDEN) visible = true;
    }
    g.changes++;
    if (!visible) {
      g.over = 'toppedOut';
      return;
    }
    g.pieces++;
    g.placed.push({ type, rot, x, presses: turns, soft: softUsed });
    g.longestGap = Math.max(g.longestGap, g.now - (lastLock ?? g.now));
    lastLock = g.now;
    clearLines();
    if (g.lines >= GOAL_LINES) g.over = 'finished';
    else spawn(draw());
  }

  function clearLines() {
    let count = 0;
    for (let row = 0; row < g.board.length; row += WIDTH) {
      if (g.board.subarray(row, row + WIDTH).includes(0)) continue;
      g.board.copyWithin(WIDTH, 0, row);
      g.board.fill(0, 0, WIDTH);
      count++;
    }
    if (count) g.clears[count - 1]++;
    g.lines += count;
    while (g.splits.length < 3 && g.lines >= (g.splits.length + 1) * 10) g.splits.push(g.now);
  }

  spawn(draw());
  return Object.assign(g, { advance, input, releaseAll, spawn, draw });
}
