import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINE_VERSION, GOAL_LINES } from '../js/config.js';
import * as e from '../js/engine.js';
import { DEFAULTS } from '../js/settings.js';
import { picture, play } from './bot.js';

const { WIDTH, HEIGHT, SHAPES, createGame } = e;
const [I, O, T, S, , J] = [0, 1, 2, 3, 4, 5];

/** A game holding a chosen piece at the spawn position. */
function gameWith(type, setup = () => {}, rules = {}) {
  const game = createGame(1, { ...DEFAULTS, ...rules });
  setup(game);
  game.spawn(type);
  return game;
}
const fillRow = (game, row, gaps = []) => {
  for (let x = 0; x < WIDTH; x++) game.board[row * WIDTH + x] = gaps.includes(x) ? 0 : 1;
};

/* ---------- rotation ---------- */

// Copied from harddrop.com/wiki/SRS, with y up. The engine derives its kicks from
// offsets instead, so the two are independent.
const KICKS = {
  '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]], '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]], '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]], '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]], '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};
const KICKS_I = {
  '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]], '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]], '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]], '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]], '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};

const cellsAt = (type, rot, x, y) => {
  const out = [];
  for (let i = 0; i < 8; i += 2) out.push((y + SHAPES[type][rot][i + 1]) * WIDTH + x + SHAPES[type][rot][i]);
  return out;
};

test('every SRS kick, for each piece and both directions', () => {
  const unreachable = [];
  for (let type = 0; type < 7; type++) {
    if (type === O) continue;
    for (const [turn, kicks] of Object.entries(type === I ? KICKS_I : KICKS)) {
      const [from, to] = turn.split('>').map(Number);
      const dir = (to - from + 4) % 4 === 1 ? 1 : -1;
      kicks.forEach(([kx, ky], n) => {
        // Only the cells of the start and of kick n are open, so earlier kicks are blocked.
        const board = new Uint8Array(WIDTH * HEIGHT).fill(1);
        const open = new Set([...cellsAt(type, from, 4, 10), ...cellsAt(type, to, 4 + kx, 10 - ky)]);
        for (const cell of open) board[cell] = 0;
        const first = kicks.findIndex(([cx, cy]) => cellsAt(type, to, 4 + cx, 10 - cy).every((cell) => open.has(cell)));
        // Sometimes the start and kick n together leave room for an earlier kick, which then wins.
        if (first !== n) unreachable.push(`${'IOTSZJL'[type]} ${turn} ${n + 1}`);
        const piece = { type, rot: from, x: 4, y: 10 };
        assert.ok(e.rotate(board, piece, dir));
        const [x, y] = kicks[first];
        assert.deepEqual(piece, { type, rot: to, x: 4 + x, y: 10 - y }, `${type} ${turn} test ${n + 1}`);
      });
      const walled = new Uint8Array(WIDTH * HEIGHT).fill(1);
      for (const cell of cellsAt(type, from, 4, 10)) walled[cell] = 0;
      const stuck = { type, rot: from, x: 4, y: 10 };
      assert.equal(e.rotate(walled, stuck, dir), false);
      assert.deepEqual(stuck, { type, rot: from, x: 4, y: 10 });
    }
  }
  // True of SRS itself: here the T always fits an earlier kick. They're two mirrored pairs.
  assert.deepEqual(unreachable, ['T 0>1 4', 'T 2>1 3', 'T 2>3 3', 'T 0>3 4']);
});

test('O turns in place', () => {
  const sorted = (rot) => cellsAt(O, rot, 4, 10).sort();
  for (let rot = 1; rot < 4; rot++) assert.deepEqual(sorted(rot), sorted(0));
});

test('pieces spawn in the hidden rows, in the usual columns', () => {
  const spots = { [I]: [13, 14, 15, 16], [O]: [4, 5, 14, 15], [T]: [4, 13, 14, 15], [S]: [4, 5, 13, 14], [J]: [3, 13, 14, 15] };
  for (const [type, cells] of Object.entries(spots)) {
    const { piece } = gameWith(Number(type));
    assert.deepEqual(cellsAt(piece.type, piece.rot, piece.x, piece.y).sort((a, b) => a - b), cells);
  }
});

/* ---------- movement ---------- */

test('a press moves one cell, 99 ms doesn’t slide and 100 ms does', () => {
  const game = gameWith(T);
  game.input(10, e.LEFT);
  assert.equal(game.piece.x, 2);
  game.advance(109);
  assert.equal(game.piece.x, 2);
  game.advance(110);
  assert.equal(game.piece.x, 0);
});

test('letting go before the charge stops the slide', () => {
  const game = gameWith(T);
  game.input(0, e.RIGHT);
  game.input(99, e.RIGHT_UP);
  game.advance(400);
  assert.equal(game.piece.x, 4);
});

test('the charge carries to the next piece and to a held one', () => {
  const game = gameWith(T);
  game.input(0, e.LEFT);
  game.input(100, e.HARD);
  const wall = () => Math.min(...SHAPES[game.piece.type][0].filter((_, i) => i % 2 === 0)) + game.piece.x;
  assert.equal(wall(), 0);
  game.input(101, e.HOLD);
  assert.equal(wall(), 0);
  // A half-finished charge carries over too.
  const half = gameWith(T);
  half.input(0, e.LEFT);
  half.input(60, e.HARD);
  const before = half.piece.x;
  half.advance(99);
  assert.equal(half.piece.x, before);
  half.advance(100);
  assert.ok(half.piece.x < before);
});

test('with both directions held the latest wins, and releasing it goes back one cell', () => {
  const game = gameWith(T);
  game.input(0, e.LEFT);
  game.input(100, e.RIGHT);
  assert.equal(game.piece.x, 1);
  game.input(150, e.RIGHT_UP);
  assert.equal(game.piece.x, 0);
  game.input(160, e.RIGHT);
  game.advance(260);
  assert.equal(game.piece.x, 7);
  game.input(300, e.RIGHT_UP);
  assert.equal(game.piece.x, 6);
  game.advance(399);
  assert.equal(game.piece.x, 6);
  game.advance(400);
  assert.equal(game.piece.x, 0);
});

test('releasing the older direction changes nothing', () => {
  const game = gameWith(T);
  game.input(0, e.LEFT);
  game.input(50, e.RIGHT);
  game.input(100, e.LEFT_UP);
  assert.equal(game.piece.x, 3);
  game.advance(150);
  assert.equal(game.piece.x, 7);
});

test('a direction held during the countdown is charged from the start', () => {
  const game = gameWith(T);
  game.input(0, e.RIGHT_CHARGED);
  assert.equal(game.piece.x, 7);
  const both = gameWith(T);
  both.input(0, e.RIGHT_CHARGED);
  both.input(0, e.LEFT_CHARGED);
  assert.equal(both.piece.x, 0); // the later press
});

test('soft drop goes to the floor without locking, and the piece can still slide and turn', () => {
  const game = gameWith(T);
  game.input(0, e.SOFT);
  assert.equal(game.piece.y, 20);
  assert.equal(game.pieces, 0);
  game.input(10, e.LEFT);
  assert.equal(game.piece.x, 2);
  game.input(20, e.CW);
  assert.equal(game.piece.rot, 1);
  game.input(30, e.HARD);
  const lowest = Math.max(...cellsAt(game.piece.type, 0, 0, game.piece.y).map((c) => Math.floor(c / WIDTH)));
  assert.ok(lowest >= HEIGHT - 4, 'the next piece drops at once'); // onto the last one
});

test('gravity is one row per 1067 ms', () => {
  const game = gameWith(T);
  game.advance(1066);
  assert.equal(game.piece.y, 0);
  game.advance(1067);
  assert.equal(game.piece.y, 1);
  game.advance(2134);
  assert.equal(game.piece.y, 2);
});

test('letting go of everything doesn’t move the piece', () => {
  for (const [first, second] of [[e.LEFT, e.RIGHT], [e.RIGHT, e.LEFT]]) {
    const game = gameWith(T);
    game.input(0, first);
    game.input(10, second);
    game.input(10, e.SOFT);
    const { x } = game.piece;
    game.releaseAll(20);
    assert.equal(game.piece.x, x);
    assert.deepEqual([game.dir, game.held.size], [0, 0]);
  }
});

/* ---------- settings ---------- */

/** The ms at which a value changes, over the first 600. */
const changes = (game, value) => {
  const at = [];
  for (let t = 1, last = value(); t <= 600; t++) {
    game.advance(t);
    if (value() !== last) at.push(t);
    last = value();
  }
  return at;
};

test('DAS and ARR, to the millisecond', () => {
  const game = gameWith(T, undefined, { das: 73, arr: 21 });
  game.input(0, e.RIGHT); // to column 4, then slides to the wall at 7
  assert.equal(game.piece.x, 4);
  assert.deepEqual(changes(game, () => game.piece.x), [73, 94, 115]);
  const instant = gameWith(T, undefined, { das: 0 });
  instant.input(0, e.RIGHT);
  assert.equal(instant.piece.x, 7);
});

test('soft drop is one row at once, then one per soft drop time', () => {
  const game = gameWith(T, undefined, { soft: 30, gravity: 200 });
  game.input(0, e.SOFT);
  assert.equal(game.piece.y, 1);
  game.input(10, e.LEFT); // another key doesn't add a row
  assert.equal(game.piece.y, 1);
  assert.deepEqual(changes(game, () => game.piece.y).slice(0, 8), [30, 60, 90, 120, 150, 180, 210, 240]);
  const slow = gameWith(T, undefined, { soft: 100, gravity: 40 }); // never slower than gravity
  slow.input(0, e.SOFT);
  assert.deepEqual(changes(slow, () => slow.piece.y).slice(0, 5), [40, 80, 100, 140, 180]);
});

test('gravity and lock delay', () => {
  const game = gameWith(T, undefined, { gravity: 25, lock: 40 });
  assert.deepEqual(changes(game, () => game.piece.y).slice(0, 3), [25, 50, 75]);
  assert.equal(game.placed.length, 1); // 20 rows, then 40 ms: locked at 540
  const before = gameWith(T, undefined, { gravity: 25, lock: 40 });
  before.advance(539);
  assert.equal(before.pieces, 0);
  before.advance(540);
  assert.equal(before.pieces, 1);
  const instant = gameWith(T, undefined, { gravity: 0 });
  instant.advance(1);
  assert.equal(instant.piece.y, 20);
});

test('everything at 0 still ends', () => {
  const game = gameWith(T, undefined, { das: 0, arr: 0, soft: 0, gravity: 0, lock: 0, next: 0 });
  game.advance(5000);
  assert.equal(game.over, 'toppedOut');
});

/* ---------- lock and hold ---------- */

test('a landed piece locks after 500 ms', () => {
  const game = gameWith(T);
  game.input(10, e.SOFT);
  game.advance(509);
  assert.equal(game.pieces, 0);
  game.advance(510);
  assert.equal(game.pieces, 1);
  const fallen = gameWith(O, (g) => fillRow(g, 3, [0])); // lands by gravity at 1067
  fallen.advance(1566);
  assert.equal(fallen.pieces, 0);
  fallen.advance(1567);
  assert.equal(fallen.pieces, 1);
});

test('the lock delay restarts on a move or turn, but not on a blocked one', () => {
  const game = gameWith(T);
  game.input(0, e.LEFT_CHARGED);
  game.input(0, e.LEFT_UP);
  game.input(0, e.SOFT);
  game.input(400, e.RIGHT); // moves, so it restarts
  game.input(410, e.RIGHT_UP);
  game.input(800, e.CW); // turns, so it restarts
  game.input(1290, e.LEFT); // moves into the wall column
  game.input(1300, e.LEFT_UP);
  const { x } = game.piece;
  game.input(1700, e.LEFT); // blocked by the wall
  assert.equal(game.piece.x, x);
  game.advance(1789);
  assert.equal(game.pieces, 0);
  game.advance(1790);
  assert.equal(game.pieces, 1);
});

test('hold works once per piece and returns the spawn rotation', () => {
  const game = gameWith(T);
  const [first, second] = game.queue;
  game.input(0, e.CW);
  game.input(0, e.HOLD);
  assert.deepEqual([game.hold, game.piece.type], [T, first]);
  game.input(1, e.HOLD);
  assert.deepEqual([game.hold, game.piece.type, game.holds], [T, first, 1]);
  game.input(2, e.HARD);
  assert.equal(game.piece.type, second);
  game.input(3, e.HOLD);
  assert.deepEqual([game.hold, game.piece.type, game.piece.rot], [second, T, 0]);
});

/* ---------- randomizer ---------- */

test('each bag has all 7 pieces, and a seed always gives the same order', () => {
  const order = (seed) => {
    const game = createGame(seed);
    const out = [game.piece.type];
    while (out.length < 70) {
      assert.ok(game.queue.length >= 6);
      out.push(game.draw());
    }
    return out;
  };
  const firsts = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const pieces = order(seed);
    firsts.add(pieces[0]);
    for (let i = 0; i < 70; i += 7) assert.equal(new Set(pieces.slice(i, i + 7)).size, 7);
  }
  assert.equal(firsts.size, 7, 'any piece can come first');
  assert.deepEqual(order(12345), order(12345));
  assert.notDeepEqual(order(1), order(2));
});

/* ---------- lines and endings ---------- */

test('clears 1 to 4 lines at once and moves the rest down', () => {
  for (let n = 1; n <= 4; n++) {
    const game = gameWith(I, (g) => {
      for (let i = 0; i < n; i++) fillRow(g, HEIGHT - 1 - i, [9]);
      g.board[(HEIGHT - 1 - n) * WIDTH] = 7; // sits on top
    });
    game.input(0, e.CW);
    game.input(0, e.RIGHT_CHARGED);
    game.input(0, e.HARD);
    assert.equal(game.lines, n);
    assert.deepEqual(game.clears, [1, 2, 3, 4].map((size) => Number(size === n)));
    assert.equal(game.board[(HEIGHT - 1) * WIDTH], 7);
    assert.equal(game.board.filter(Boolean).length, 1 + (4 - n));
  }
});

test('finishes at 40 lines or past it, on the millisecond the piece locks', () => {
  const game = gameWith(I, (g) => {
    for (let i = 0; i < 4; i++) fillRow(g, HEIGHT - 1 - i, [9]);
    g.lines = GOAL_LINES - 2;
    g.splits = [1, 2, 3];
  });
  game.input(0, e.CW);
  game.input(0, e.RIGHT_CHARGED);
  game.input(777, e.HARD);
  assert.deepEqual([game.over, game.lines, game.now], ['finished', 42, 777]);
  game.advance(5000);
  game.input(5000, e.HARD);
  assert.equal(game.now, 777);
});

test('splits are taken once each, even when one clear passes the mark', () => {
  const game = gameWith(I, (g) => {
    for (let i = 0; i < 4; i++) fillRow(g, HEIGHT - 1 - i, [9]);
    g.lines = 8;
  });
  game.input(5, e.CW);
  game.input(5, e.RIGHT_CHARGED);
  game.input(5, e.HARD);
  assert.deepEqual(game.splits, [5]);
});

test('tops out when a new piece has no room', () => {
  const game = gameWith(O, (g) => { for (let y = 2; y < HEIGHT; y++) fillRow(g, y, [0]); g.board[4] = 1; });
  assert.equal(game.over, 'toppedOut');
});

test('tops out when a piece locks above the visible board, but not if part of it is visible', () => {
  const above = gameWith(O, (g) => { for (let y = 2; y < HEIGHT; y++) fillRow(g, y, [0]); });
  above.input(0, e.HARD);
  assert.deepEqual([above.over, above.pieces], ['toppedOut', 0]);
  const partly = gameWith(O, (g) => { for (let y = 3; y < HEIGHT; y++) fillRow(g, y, [0]); });
  partly.input(0, e.LEFT_CHARGED);
  partly.input(0, e.HARD);
  assert.deepEqual([partly.over, partly.pieces], [null, 1]);
});

/* ---------- timing and replays ---------- */

/** Everything that matters about a finished run. */
const result = (game) => ({ over: game.over, ms: game.now, board: picture(game), splits: game.splits, placed: game.placed, presses: game.presses, inputs: game.inputs });

function replay(seed, inputs, frames = () => Infinity, rules = DEFAULTS) {
  const game = createGame(seed, rules);
  let frame = 0;
  for (const input of inputs) {
    while (frame < (input >>> 4)) {
      game.advance(Math.floor(frame));
      frame += frames();
    }
    game.input(input >>> 4, input & 15);
  }
  game.advance(game.now + 60000);
  return game;
}

test('the frame rate never changes a run', () => {
  let n = 0;
  const uneven = () => 1 + (n = (n * 75 + 74) % 65537) % 90;
  for (const seed of [1, 2, 3]) {
    const game = play(seed);
    const want = result(replay(seed, game.inputs));
    assert.ok(want.placed.length > 50);
    for (const frames of [() => 1000 / 60, () => 1000 / 120, uneven]) {
      assert.deepEqual(result(replay(seed, game.inputs, frames)), want);
    }
  }
});

test('a run replays exactly with the settings it was played with', () => {
  const rules = { ...DEFAULTS, das: 83, arr: 17, soft: 7, gravity: 90, lock: 211 };
  for (const seed of [1, 2, 3]) {
    const game = play(seed, rules);
    assert.ok(game.pieces > 20);
    const again = (settings) => {
      const copy = replay(seed, game.inputs, () => 1000 / 60, settings);
      copy.advance(game.now);
      return [copy.placed.slice(0, game.pieces), copy.splits];
    };
    assert.deepEqual(again(rules), [game.placed, game.splits]);
    assert.notDeepEqual(again(DEFAULTS), [game.placed, game.splits]);
  }
});

test('a late key is applied, and recorded, at the current time', () => {
  const game = gameWith(T);
  game.advance(50);
  game.input(40, e.LEFT);
  assert.deepEqual(game.inputs, [50 << 4 | e.LEFT]);
});

test('repeated presses and stray releases aren’t recorded', () => {
  const game = gameWith(T);
  for (const code of [e.LEFT_UP, e.RIGHT_UP, e.SOFT_UP, e.LEFT, e.LEFT, e.LEFT_CHARGED, e.LEFT_UP, e.LEFT_UP]) game.input(0, code);
  assert.deepEqual(game.inputs, [e.LEFT, e.LEFT_UP]);
  assert.equal(game.presses, 1);
});

// If this fails, the engine now plays old replays differently. Bump ENGINE_VERSION
// and run `node test/bot.js write`.
test('saved example runs still give the same time and board', () => {
  const saved = JSON.parse(readFileSync(new URL('fixtures/runs.json', import.meta.url), 'utf8'));
  assert.ok(saved.length >= 3);
  const used = new Set();
  for (const run of saved) {
    assert.equal(run.version, ENGINE_VERSION);
    const game = replay(run.seed, run.inputs);
    assert.deepEqual([game.over, game.now, game.splits], ['finished', run.ms, run.splits]);
    assert.deepEqual(picture(game), run.board);
    for (const input of run.inputs) used.add(input & 15);
  }
  for (let code = 0; code < e.LEFT_CHARGED; code++) assert.ok(used.has(code), `the examples use input ${code}`);
});
