import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS } from '../js/config.js';
import * as s from '../js/settings.js';

test('the defaults are the tuned settings', () => {
  assert.deepEqual(s.DEFAULTS, { das: 100, arr: 0, soft: 0, gravity: 1067, lock: 500, next: 6 });
});

test('typed settings are whole and in range', () => {
  const typed = { 87: 87, 0: 0, '12.6': 13, '-5': 0, 99999: 1000, '': null, ' ': null, abc: null };
  for (const [text, value] of Object.entries(typed)) assert.equal(s.parseSetting('das', text), value, `"${text}"`);
  assert.equal(s.parseSetting('next', '9'), 6);
});

test('missing or damaged settings fall back one by one', () => {
  for (const saved of [null, undefined, 5, [], {}]) assert.deepEqual(s.readSettings(saved), s.DEFAULTS);
  assert.deepEqual(s.readSettings({ das: 80, arr: -1, soft: '5', gravity: 1.5, lock: 1e9, other: 1 }), { ...s.DEFAULTS, das: 80 });
});

test('a new key swaps with the action that had it', () => {
  const moved = s.bind(KEYS, 'hold', 'ShiftLeft');
  assert.deepEqual(moved, { ...KEYS, hold: 'ShiftLeft' });
  assert.deepEqual(s.bind(moved, 'hard', 'ArrowUp'), { ...moved, hard: 'ArrowUp', cw: 'Space' });
  assert.deepEqual(s.bind(KEYS, 'hold', 'KeyC'), KEYS);
});

test('damaged, shared or reserved keys bring back the defaults', () => {
  const good = { ...KEYS, hold: 'KeyS' };
  assert.deepEqual(s.readKeys(good), good);
  for (const hold of [undefined, '', 5, 'KeyZ', 'Escape', 'MetaLeft']) assert.deepEqual(s.readKeys({ ...KEYS, hold }), KEYS);
  assert.deepEqual(s.readKeys(null), KEYS);
});

test('key names', () => {
  const names = { KeyZ: 'Z', Digit1: '1', ShiftLeft: 'Left Shift', ArrowUp: '↑', Numpad4: 'Numpad 4', Space: 'Space', F5: 'F5' };
  for (const [code, name] of Object.entries(names)) assert.equal(s.keyName(code), name);
});
