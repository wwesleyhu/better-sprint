import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../js/stats.js';
import { createGame } from '../js/engine.js';
import { play } from './bot.js';

const NOW = new Date(2026, 11, 31, 12).getTime();
const MINUTE = 60000;
let clock = NOW - 20 * MINUTE;
const run = (ms, more = {}) => ({
  at: (clock += 1), end: 'finished', paused: false, ms, lines: 40, pieces: 100, presses: 300, faults: 8, holds: 10,
  clears: [0, 0, 0, 10], splits: [ms / 4, ms / 2, ms * 3 / 4], longestGap: 900, ...more,
});

test('each way a run ends reaches only the right stats', () => {
  const before = [run(60000), run(58000)];
  const view = (runs) => {
    const counted = s.countedRuns(runs);
    const last10 = s.averages(counted.slice(-10)).ms;
    const [won, abandoned, toppedOut] = ['finished', 'abandoned', 'toppedOut'].map((end) => s.rate(runs, end));
    return { counted: counted.length, pb: s.bestRun(counted).ms, last10, today: s.current(runs, NOW).today.length, rates: { finished: won, abandoned, toppedOut } };
  };
  const base = view(before);
  assert.deepEqual(base, { counted: 2, pb: 58000, last10: 59000, today: 2, rates: { finished: 1, abandoned: 0, toppedOut: 0 } });
  // Fast times, so that any of them leaking into the PB would show.
  assert.deepEqual(view([...before, run(50000)]), { ...base, counted: 3, pb: 50000, last10: 56000, today: 3 });
  assert.deepEqual(view([...before, run(50000, { paused: true })]), base);
  const third = { finished: 2 / 3, abandoned: 0, toppedOut: 0 };
  assert.deepEqual(view([...before, run(5000, { end: 'abandoned' })]), { ...base, rates: { ...third, abandoned: 1 / 3 } });
  assert.deepEqual(view([...before, run(5000, { end: 'toppedOut' })]), { ...base, rates: { ...third, toppedOut: 1 / 3 } });
});

test('a record holds what the game counted', () => {
  const game = play(1);
  const saved = s.toRun({ game, at: 123, paused: false });
  assert.deepEqual([saved.at, saved.end, saved.ms, saved.pieces], [123, 'finished', game.now, game.placed.length]);
  assert.equal(saved.clears.reduce((sum, n, i) => sum + n * (i + 1), 0), saved.lines);
  assert.equal(s.segments(saved).reduce((a, b) => a + b), saved.ms);
  assert.ok(saved.longestGap > 0 && saved.longestGap < saved.ms);
  assert.equal(s.toRun({ game: createGame(1), at: 1, paused: true }).end, 'abandoned');
});

test('nothing breaks without runs', () => {
  assert.deepEqual(s.current([], NOW), { today: [], session: [] });
  assert.deepEqual([s.bestRun([]), s.rate([], 'finished'), s.averages([]).pps, s.averages([]).segments[0]], Array(4).fill(null));
  assert.deepEqual(s.trend([]), []);
});

test('a session ends after a 60-minute gap, and any start keeps it going', () => {
  const at = (minutes, more) => run(60000, { at: NOW - minutes * MINUTE, ...more });
  assert.equal(s.current([at(200), at(61)], NOW).session.length, 1); // ended exactly 60 minutes ago
  assert.equal(s.current([at(62)], NOW).session.length, 0);
  assert.equal(s.current([at(110), at(20)], NOW).session.length, 1);
  assert.equal(s.current([at(110), at(60, { end: 'abandoned' }), at(20)], NOW).session.length, 2);
});

test('today follows the local calendar day', () => {
  const midnight = new Date(2026, 11, 31).getTime();
  assert.equal(s.current([run(60000, { at: midnight - 1 }), run(60000, { at: midnight })], NOW).today.length, 1);
});

test('rates', () => {
  const quit = run(1, { end: 'abandoned' });
  const runs = [quit, run(60000), quit, run(1, { end: 'toppedOut' })];
  assert.deepEqual(['abandoned', 'toppedOut', 'finished'].map((end) => s.rate(runs, end)), [0.5, 0.25, 0.25]);
});

test('segments, averages and the trend', () => {
  const counted = Array.from({ length: 30 }, (_, i) => run(60000 - i * 100, { faults: i }));
  assert.deepEqual(s.segments(run(40000, { splits: [9000, 20000, 31000] })), [9000, 11000, 11000, 9000]);
  const { pps, pieces, keys, faults, segments } = s.averages([run(50000, { faults: 4 }), run(100000)]);
  assert.deepEqual([pps, pieces, keys, faults, segments], [1.5, 100, 3, 6, Array(4).fill(18750)]);
  const points = s.trend(counted);
  assert.deepEqual([points[8].average, points[9].average, points[29].average], [null, 59550, 57550]);
  assert.equal(points[29].pb, 57100);
});

test('times are cut to hundredths, never rounded up', () => {
  const shown = { 0: '0.00', 54218: '54.21', 54999: '54.99', 59999: '59.99', 60000: '1:00.00', 65009: '1:05.00', 754320: '12:34.32' };
  for (const [ms, text] of Object.entries(shown)) assert.equal(s.formatTime(Number(ms)), text);
  assert.equal(s.formatTime(null), '–');
});

test('targets', () => {
  const read = { 55: 55000, '54.5': 54500, '1:05': 65000, ' 1:05.25 ': 65250, '': null, 0: null, abc: null, '-5': null, '1:2:3': null };
  for (const [text, ms] of Object.entries(read)) assert.equal(s.parseTarget(text), ms, text);
  assert.deepEqual([54218, 55000, 55001, 60000].map(s.defaultTarget), [50000, 50000, 55000, 55000]);
});
