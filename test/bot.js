// A simple player, used to make realistic runs. Not a test.
// `node test/bot.js write` saves new example runs, for when ENGINE_VERSION is bumped.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION } from '../js/config.js';
import * as e from '../js/engine.js';

const { WIDTH, HEIGHT, SHAPES, fits } = e;

/** Lower is better: holes, then height, then bumps. */
function badness(board, type, rot, x, y) {
  const after = Uint8Array.from(board);
  for (let i = 0; i < 8; i += 2) {
    const cy = y + SHAPES[type][rot][i + 1];
    if (cy < 0) return Infinity;
    after[cy * WIDTH + x + SHAPES[type][rot][i]] = 1;
  }
  let full = 0;
  for (let row = 0; row < HEIGHT; row++) if (after.subarray(row * WIDTH, (row + 1) * WIDTH).every(Boolean)) full++;
  let holes = 0;
  let bumps = 0;
  let total = 0;
  let last = null;
  for (let cx = 0; cx < WIDTH; cx++) {
    let top = 0;
    while (top < HEIGHT && !after[top * WIDTH + cx]) top++;
    for (let cy = top; cy < HEIGHT; cy++) if (!after[cy * WIDTH + cx]) holes++;
    if (last !== null) bumps += Math.abs(top - last);
    last = top;
    total += HEIGHT - top;
  }
  return 0.51 * total - 0.76 * full + 0.36 * holes * 3 + 0.18 * bumps;
}

function best(game, type) {
  let pick = { score: Infinity };
  for (let rot = 0; rot < 4; rot++) {
    for (let x = -2; x < WIDTH; x++) {
      if (!fits(game.board, type, rot, x, 0)) continue;
      let y = 0;
      while (fits(game.board, type, rot, x, y + 1)) y++;
      const score = badness(game.board, type, rot, x, y);
      if (score < pick.score) pick = { score, rot, x };
    }
  }
  return pick;
}

/** Plays a whole run. Mixes taps, slides, holds, soft drops and waits for the lock delay. */
export function play(seed, rules) {
  const game = e.createGame(seed, rules);
  let random = seed;
  const ms = (from, to) => {
    random = Math.imul(random, 48271) + 11 >>> 0;
    return from + (random >>> 8) % (to - from + 1);
  };
  let t = 0;
  const tap = (down, up) => {
    game.input(t += ms(20, 60), down);
    if (up !== undefined) game.input(t += ms(20, 60), up);
  };
  while (!game.over && game.pieces < 200) {
    const { pieces } = game;
    let goal = best(game, game.piece.type);
    const other = game.hold < 0 ? game.queue[0] : game.hold;
    if (best(game, other).score < goal.score) {
      tap(e.HOLD);
      if (game.over) break;
      goal = best(game, game.piece.type);
    }
    if (goal.rot === 3) tap(e.CCW);
    else for (let i = 0; i < goal.rot; i++) tap(e.CW);
    const dx = goal.x - game.piece.x;
    const [down, up] = dx < 0 ? [e.LEFT, e.LEFT_UP] : [e.RIGHT, e.RIGHT_UP];
    if (Math.abs(dx) > 2) { // slide to the wall, then tap back
      game.input(t += ms(20, 60), down);
      game.input(t += ms(100, 130), up);
    }
    while (game.pieces === pieces && !game.over && game.piece.x !== goal.x) {
      const left = goal.x < game.piece.x;
      const x = game.piece.x;
      tap(left ? e.LEFT : e.RIGHT, left ? e.LEFT_UP : e.RIGHT_UP);
      if (game.piece.x === x) break;
    }
    const how = ms(0, 19);
    if (how < 2) tap(e.SOFT, e.SOFT_UP);
    if (how === 0) game.advance(t += 600); // wait for it to lock
    else tap(e.HARD);
  }
  return game;
}

/** The board as 22 rows of text. */
export const picture = (game) => Array.from({ length: HEIGHT }, (_, y) => (
  Array.from(game.board.subarray(y * WIDTH, (y + 1) * WIDTH), (c) => '.IOTSZJL'[c]).join('')));

if (process.argv[2] === 'write') {
  const runs = [];
  for (let seed = 1; runs.length < 4; seed++) {
    const game = play(seed);
    if (game.over !== 'finished') continue;
    runs.push({ version: ENGINE_VERSION, seed, inputs: game.inputs, ms: game.now, splits: game.splits, board: picture(game) });
  }
  writeFileSync(fileURLToPath(new URL('fixtures/runs.json', import.meta.url)), JSON.stringify(runs, null, 1).replace(/\n {3}(?=[\d\]])/g, ' '));
  console.log(runs.map((r) => `${r.seed}: ${r.ms} ms, ${r.inputs.length} inputs`).join('\n'));
}
