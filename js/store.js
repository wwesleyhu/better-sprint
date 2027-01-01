// IndexedDB, and backup files. Replays are apart so Stats can open without them.

import { GOAL_LINES } from './config.js';
import { RIGHT_CHARGED } from './engine.js';
import { DEFAULTS, isSetting, readSettings } from './settings.js';

const NAME = 'better-sprint';
const PENDING = `${NAME}-pending`; // a run cut off by closing the tab

let db;

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const read = (name) => db.transaction(name).objectStore(name);
async function write(change) {
  const tx = db.transaction(['runs', 'replays'], 'readwrite');
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  await change(tx.objectStore('runs'), tx.objectStore('replays'));
  return finished;
}

/** Opens storage and moves over a run left by a closed tab. */
export async function open() {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('runs', { keyPath: 'at' });
    request.result.createObjectStore('replays', { keyPath: 'at' }).createIndex('version', 'version');
  };
  db = await done(request);
  navigator.storage?.persist();
  const left = localStorage.getItem(PENDING);
  if (left) await addMissing({ runs: [JSON.parse(left)], replays: [] });
  localStorage.removeItem(PENDING);
}

export const stash = (run) => localStorage.setItem(PENDING, JSON.stringify(run));

export const allRuns = async () => done(read('runs').getAll());
export const allReplays = async () => done(read('replays').getAll());
export const getReplay = async (at) => done(read('replays').get(at));
/** Start times of an engine version's replays. */
export const replayKeys = async (version) => done(read('replays').index('version').getAllKeys(version));

export const save = (run, replay) => write((runs, replays) => {
  runs.put(run);
  if (replay) replays.put(replay);
});
export const remove = (at) => write((runs, replays) => {
  runs.delete(at);
  replays.delete(at);
});

/** Adds the records that aren't stored yet, all or nothing. */
export const addMissing = (data) => write(async (runs, replays) => {
  for (const run of missing(data.runs, await done(runs.getAllKeys()))) runs.put(run);
  for (const replay of missing(data.replays, await done(replays.getAllKeys()))) replays.put(replay);
});

/** Records with a new key, without repeats. */
export function missing(records, keys) {
  const known = new Set(keys);
  return records.filter(({ at }) => !known.has(at) && known.add(at));
}

/** Everything as JSON text. A replay needs its run to be listed. */
export function writeBackup(target, runs, replays) {
  const listed = new Set(runs.map((r) => r.at));
  const kept = replays.filter((r) => listed.has(r.at)).map((r) => ({ ...r, inputs: [...r.inputs] }));
  return JSON.stringify({ app: NAME, version: 1, target, runs, replays: kept });
}

const COUNTS = ['at', 'ms', 'lines', 'pieces', 'presses', 'faults', 'holds', 'longestGap'];
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
const isUint32 = (v) => isCount(v) && v <= 0xffffffff;
const rises = (list) => list.every((v, i) => isCount(v) && !(v < list[i - 1]));

function check(ok) {
  if (!ok) throw new Error('This file isn’t a backup, or it’s damaged. Nothing was imported.');
}

/** Keeps only the fields we know. */
function cleanRun({ end, paused, clears, splits, ...rest }) {
  const run = { end, paused, clears, splits };
  for (const key of COUNTS) check(isCount(run[key] = rest[key]));
  const won = end === 'finished';
  check(won || end === 'abandoned' || end === 'toppedOut');
  check(typeof paused === 'boolean' && run.at <= 8.64e15); // the latest date there is
  check(clears.length === 4 && clears.every(isCount));
  check(Array.isArray(splits) && splits.length <= 3 && rises([...splits, run.ms]));
  check(!won || (splits.length === 3 && run.ms && run.pieces && run.lines >= GOAL_LINES));
  return run;
}

const cleanReplay = (runs) => ({ at, version, seed, rules, inputs }) => {
  check(runs.some((r) => r.at === at && r.end === 'finished') && isCount(version) && isUint32(seed));
  check(inputs.every((v) => isUint32(v) && (v & 15) <= RIGHT_CHARGED) && rises(inputs.map((v) => v >>> 4)));
  const replay = { at, version, seed, inputs: Uint32Array.from(inputs) };
  if (rules === undefined) return replay; // from before settings existed
  check(Object.keys(DEFAULTS).every((name) => isSetting(name, rules[name])));
  return { ...replay, rules: readSettings(rules) };
};

/** Reads a backup file. Throws unless every record is sound. */
export function readBackup(text) {
  try {
    const { app, version, target, runs, replays } = JSON.parse(text);
    check(app === NAME && version === 1);
    const cleanRuns = runs.map(cleanRun);
    return { target: isCount(target) && target ? target : null, runs: cleanRuns, replays: replays.map(cleanReplay(cleanRuns)) };
  } catch {
    check(false); // one message, whatever is wrong
  }
}
