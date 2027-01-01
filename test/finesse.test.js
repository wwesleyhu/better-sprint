import test from 'node:test';
import assert from 'node:assert/strict';
import { countFaults, fewestPresses, minimums } from '../js/finesse.js';

// Worked out by hand for this set of keys: tap, slide to the wall, and turn either way.
// Each row lists the leftmost-to-rightmost placements of a rotation.
const TWO_WIDE_TURNED = [2, 2, 2, 1, 1, 2, 3, 2, 2]; // S and Z, standing
const EXPECTED = {
  I: { type: 0, 0: [1, 2, 1, 0, 1, 2, 1], 1: [2, 2, 2, 2, 1, 1, 2, 2, 2, 2] },
  O: { type: 1, 0: [1, 2, 2, 1, 0, 1, 2, 2, 1] },
  S: { type: 3, 0: [1, 2, 1, 0, 1, 2, 2, 1], 1: TWO_WIDE_TURNED },
  Z: { type: 4, 0: [1, 2, 1, 0, 1, 2, 2, 1], 1: TWO_WIDE_TURNED },
  ...Object.fromEntries([['T', 2], ['J', 5], ['L', 6]].map(([name, type]) => [name, {
    type,
    0: [1, 2, 1, 0, 1, 2, 2, 1],
    1: [2, 2, 3, 2, 1, 2, 3, 3, 2],
    2: [3, 4, 3, 2, 3, 4, 4, 3], // two turns, without a 180 key
    3: [2, 3, 2, 1, 2, 3, 3, 2, 2],
  }])),
};
// x of the box when the piece touches the left wall, by rotation.
const AT_WALL = (type, rot) => (type === 0 && rot === 1 ? -2 : type > 1 && rot === 1 ? -1 : 0);

test('minimums match the hand-checked list', () => {
  for (const [name, { type, ...rows }] of Object.entries(EXPECTED)) {
    for (const [rot, row] of Object.entries(rows)) {
      const got = row.map((_, i) => fewestPresses(type, Number(rot), AT_WALL(type, Number(rot)) + i));
      assert.deepEqual(got, row, `${name} rotation ${rot}`);
    }
  }
});

test('covers all 162 placements', () => {
  assert.equal(minimums().reduce((sum, table) => sum + table.size, 0), 162);
});

test('counts extra presses, except on soft-dropped pieces', () => {
  const spawn = { type: 2, rot: 0, x: 3 };
  assert.equal(countFaults([]), 0);
  assert.equal(countFaults([{ ...spawn, presses: 0, soft: false }]), 0);
  assert.equal(countFaults([{ ...spawn, presses: 2, soft: false }]), 2);
  assert.equal(countFaults([{ ...spawn, presses: 2, soft: true }]), 0);
  // A carried slide can beat the minimum. That doesn't pay for a fault elsewhere.
  assert.equal(countFaults([{ ...spawn, x: 0, presses: 0, soft: false }, { ...spawn, presses: 1, soft: false }]), 1);
});
