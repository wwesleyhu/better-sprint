// Run records, averages, PBs and rates. Pure. Lists are oldest first.

import { countFaults } from './finesse.js';

/**
 * at is the start in epoch ms. clears counts singles to tetrises. splits are at 10, 20 and 30 lines.
 * @typedef {{ at: number, end: 'finished' | 'abandoned' | 'toppedOut', paused: boolean, ms: number,
 *   lines: number, pieces: number, presses: number, faults: number, holds: number,
 *   clears: number[], splits: number[], longestGap: number }} Run
 */

const SESSION_GAP_MS = 60 * 60 * 1000;

/** What's saved for a run. @returns {Run} */
export function toRun({ game, at, paused }) {
  const { lines, pieces, presses, holds, clears, splits, longestGap } = game;
  return { at, end: game.over ?? 'abandoned', paused, ms: game.now, faults: countFaults(game.placed), lines, pieces, presses, holds, clears, splits, longestGap };
}

/** What PBs, averages and the model use. */
export const countedRuns = (runs) => runs.filter((r) => r.end === 'finished' && !r.paused);

/** Null for an empty list. */
const mean = (list, of) => (list.length ? list.reduce((sum, v) => sum + of(v), 0) / list.length : null);

export const pps = (run) => (run.ms ? run.pieces / run.ms * 1000 : 0);

/** 65000 is "1:05.00". Cut, not rounded. */
export function formatTime(ms) {
  if (ms === null) return '–';
  const minutes = Math.floor(ms / 60000);
  const seconds = (Math.floor(ms % 60000 / 10) / 100).toFixed(2);
  return minutes ? `${minutes}:${seconds.padStart(5, '0')}` : seconds;
}

/** Reads "55", "54.5" or "1:05" as ms, or null. */
export function parseTarget(text) {
  const [, minutes = 0, seconds] = /^(?:(\d{1,2}):)?(\d{1,3}(?:\.\d{1,3})?)$/.exec(text.trim()) ?? [];
  return Math.round((minutes * 60 + Number(seconds)) * 1000) || null;
}

export const bestRun = (counted) => counted.reduce((best, r) => (best && best.ms <= r.ms ? best : r), null);

export const defaultTarget = (pb) => (Math.ceil(pb / 5000) - 1) * 5000;

/** Today's counted runs, and this session's. */
export function current(runs, now = Date.now()) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  // Any start keeps a session going.
  let from = now;
  for (const r of [...runs].reverse()) {
    if (from - (r.at + r.ms) > SESSION_GAP_MS) break;
    from = r.at;
  }
  const since = (at) => countedRuns(runs).filter((r) => r.at >= at);
  return { today: since(midnight), session: since(from) };
}

export const rate = (runs, end) => mean(runs, (r) => (r.end === end ? 1 : 0));

/** Time taken by each 10 lines. */
export const segments = (run) => [...run.splits, run.ms].map((t, i, all) => t - (all[i - 1] ?? 0));

export const averages = (runs) => ({
  ms: mean(runs, (r) => r.ms),
  pps: mean(runs, pps),
  pieces: mean(runs, (r) => r.pieces),
  keys: mean(runs, (r) => r.presses / r.pieces),
  faults: mean(runs, (r) => r.faults),
  segments: [0, 1, 2, 3].map((i) => mean(runs, (r) => segments(r)[i])),
});

/** Each time with its 10-run average and the PB so far. */
export function trend(counted) {
  let pb = Infinity;
  return counted.map(({ ms }, i) => {
    pb = Math.min(pb, ms);
    return { ms, pb, average: i < 9 ? null : mean(counted.slice(i - 9, i + 1), (r) => r.ms) };
  });
}
