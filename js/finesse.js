// Fewest presses for each placement, found with the real controls. Pure.

import { HEIGHT, SHAPES, WIDTH, fits, rotate, spawnX } from './engine.js';

const EMPTY = new Uint8Array(WIDTH * HEIGHT);
const open = (p, dir) => fits(EMPTY, p.type, p.rot, p.x + dir, p.y);

/** Names the cells a piece fills, so turns that look the same are one placement. */
function placement(type, rot, x) {
  const cells = SHAPES[type][rot];
  const top = Math.min(cells[1], cells[3], cells[5], cells[7]);
  let key = 0;
  for (let i = 0; i < 8; i += 2) key += 2 ** ((cells[i + 1] - top) * WIDTH + x + cells[i]);
  return key;
}

/** Breadth-first search from spawn. @returns {Map<number, number>} */
function search(type) {
  const fewest = new Map();
  const seen = new Set();
  let wave = [{ type, rot: 0, x: spawnX(type), y: 8 }]; // y is clear of the floor for any kick
  for (let presses = 0; wave.length; presses++) {
    const next = [];
    for (const piece of wave) {
      const state = piece.rot * 100 + piece.x;
      if (seen.has(state)) continue;
      seen.add(state);
      const key = placement(type, piece.rot, piece.x);
      if (!fewest.has(key)) fewest.set(key, presses);
      for (const dir of [-1, 1]) {
        const [tapped, slid, turned] = [{ ...piece }, { ...piece }, { ...piece }];
        if (open(tapped, dir)) tapped.x += dir;
        while (open(slid, dir)) slid.x += dir;
        rotate(EMPTY, turned, dir);
        next.push(tapped, slid, turned);
      }
    }
    wave = next;
  }
  return fewest;
}

let tables; // searched on first use
export const minimums = () => (tables ??= SHAPES.map((_, type) => search(type)));
export const fewestPresses = (type, rot, x) => minimums()[type].get(placement(type, rot, x));

/** Extra presses over a run. Soft drops aren't scored, since tucks and spins need more. */
export const countFaults = (placed) => placed.reduce((sum, p) => (
  sum + (p.soft ? 0 : Math.max(0, p.presses - fewestPresses(p.type, p.rot, p.x)))), 0);
