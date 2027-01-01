import test from 'node:test';
import assert from 'node:assert/strict';
import { missing, readBackup, writeBackup } from '../js/store.js';
import { DEFAULTS } from '../js/settings.js';
import { toRun } from '../js/stats.js';
import { play } from './bot.js';

const game = play(1);
const record = (at) => toRun({ game, at, paused: false });
const write = ({ target, runs, replays }) => writeBackup(target, runs, replays);
const sample = () => ({
  target: 55000,
  runs: [record(1000), { ...record(2000), end: 'abandoned', lines: 3, splits: [] }],
  replays: [{ at: 1000, version: 1, seed: 1, inputs: Uint32Array.from(game.inputs) }],
});

test('a backup comes back the same', () => {
  assert.deepEqual(readBackup(write(sample())), sample());
  const tuned = sample();
  tuned.replays[0].rules = { ...DEFAULTS, das: 80 };
  assert.deepEqual(readBackup(write(tuned)), tuned);
});

test('replays of unlisted runs are left out', () => {
  const data = sample();
  data.runs.shift();
  assert.deepEqual(readBackup(write(data)).replays, []);
});

test('importing twice adds nothing', () => {
  const { runs } = readBackup(write(sample()));
  const first = missing(runs, [2000]);
  assert.deepEqual(first.map((r) => r.at), [1000]);
  assert.deepEqual(missing(runs, [2000, ...first.map((r) => r.at)]), []);
  assert.equal(missing([...runs, ...runs], []).length, 2); // repeats inside one file
});

test('one damaged record rejects the whole file', () => {
  const damage = {
    'another app': (d) => { d.app = 'x'; },
    'a later format': (d) => { d.version = 2; },
    'no runs': (d) => { delete d.runs; },
    'an empty record': (d) => { d.runs.push(null); },
    'a text time': (d) => { d.runs[0].ms = '54218'; },
    'a fraction': (d) => { d.runs[0].ms = 1.5; },
    'an impossible date': (d) => { d.runs[0].at = 9e15; },
    'an unknown ending': (d) => { d.runs[0].end = 'won'; },
    'no paused': (d) => { delete d.runs[0].paused; },
    'three clears': (d) => { d.runs[0].clears.pop(); },
    'a missing split': (d) => { d.runs[0].splits.pop(); },
    'splits out of order': (d) => { d.runs[0].splits.reverse(); },
    'a finish at 39 lines': (d) => { d.runs[0].lines = 39; },
    'a replay without a run': (d) => { d.replays[0].at = 5; },
    'a replay of an abandoned run': (d) => { d.replays[0].at = 2000; },
    'an unknown input': (d) => { d.replays[0].inputs[0] = 15; },
    'inputs out of order': (d) => { d.replays[0].inputs.reverse(); },
    'empty rules': (d) => { d.replays[0].rules = null; },
    'rules out of range': (d) => { d.replays[0].rules = { ...DEFAULTS, gravity: -1 }; },
    'a rule missing': (d) => { d.replays[0].rules = { das: 100 }; },
    'inputs as an object': (d) => { d.replays[0].inputs = {}; },
  };
  for (const [name, change] of Object.entries(damage)) {
    const data = JSON.parse(write(sample()));
    change(data);
    assert.throws(() => readBackup(JSON.stringify(data)), /Nothing was imported/, name);
  }
  for (const text of ['', 'null', '[]', '{"app":', write(sample()).slice(0, -20)]) {
    assert.throws(() => readBackup(text), /Nothing was imported/);
  }
});

test('unknown fields are dropped and a bad target is ignored', () => {
  const data = JSON.parse(write(sample()));
  data.runs[0].extra = '<b>';
  data.target = 'soon';
  const read = readBackup(JSON.stringify(data));
  assert.equal(read.runs[0].extra, undefined);
  assert.equal(read.target, null);
});
