import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/model.js';

/** Repeatable normal noise. */
function noise(seed) {
  let a = seed;
  const next = () => (a = Math.imul(a, 48271) + 11 >>> 0) / 2 ** 32;
  for (let i = 0; i < 5; i++) next();
  return () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
}
const player = (count, a, b, spread, seed = 1) => {
  const random = noise(seed);
  return Array.from({ length: count }, (_, i) => a + b * Math.log(i + 1) + spread * random());
};
const near = (got, want, by) => assert.ok(Math.abs(got - want) <= by, `${got} is within ${by} of ${want}`);
const A = Math.log(90000);

test('recovers a known curve', () => {
  const exact = m.fitCurve(player(200, A, -0.08, 0));
  near(exact.a, A, 1e-9);
  near(exact.b, -0.08, 1e-9);
  near(exact.s, 0, 1e-6);
  let a = 0, b = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const fit = m.fitCurve(player(300, A, -0.08, 0.07, seed));
    a += fit.a / 200;
    b += fit.b / 200;
  }
  near(a, A, 0.03);
  near(b, -0.08, 0.005);
});

test('the fit matches weighted least squares and its errors worked out directly', () => {
  const ys = player(40, A, -0.05, 0.07, 9);
  const fit = m.fitCurve(ys);
  const w = ys.map((_, i) => 0.5 ** ((40 - 1 - i) / 30));
  const x = ys.map((_, i) => Math.log(i + 1));
  const sum = (of) => ys.reduce((total, _, i) => total + of(i), 0);
  const [s0, s1, s2, t0, t1] = [sum((i) => w[i]), sum((i) => w[i] * x[i]), sum((i) => w[i] * x[i] ** 2), sum((i) => w[i] * ys[i]), sum((i) => w[i] * x[i] * ys[i])];
  const det = s0 * s2 - s1 ** 2;
  const slope = (i) => w[i] * (s0 * x[i] - s1) / det; // each run's pull on b
  const level = (i) => w[i] * (s2 - s1 * x[i]) / det; // and on a
  near(fit.b, (s0 * t1 - s1 * t0) / det, 1e-9);
  near(fit.a, (s2 * t0 - s1 * t1) / det, 1e-9);
  const hat = (i, j) => level(j) + slope(j) * x[i];
  let spare = 0; // expected weighted squared error for a variance of 1
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) spare += w[i] * (Number(i === j) - hat(i, j)) ** 2;
  const variance = sum((i) => w[i] * (ys[i] - fit.a - fit.b * x[i]) ** 2) / spare;
  near(fit.seB, Math.sqrt(variance * sum((i) => slope(i) ** 2)), 1e-9);
  near(fit.s, Math.sqrt(variance * (1 + sum((i) => (level(i) + slope(i) * Math.log(41)) ** 2))), 1e-9);
});

test('the recent average uses the last 20 runs', () => {
  const ys = [...Array(30).fill(5), ...Array.from({ length: 20 }, (_, i) => 10 + (i % 2))];
  const { mu, s } = m.recentAverage(ys);
  near(mu, 10.5, 1e-12);
  near(s, Math.sqrt(20 * 0.25 / 19 * (1 + 1 / 20)), 1e-12);
});

test('predictions start at 10 runs and the curve joins at 30', () => {
  const ys = player(60, A, -0.2, 0.01);
  assert.equal(m.predict(ys.slice(0, 9)), null);
  assert.equal(m.predict(ys.slice(0, 10)).method, 'recent');
  assert.equal(m.predict(ys.slice(0, 29)).tests, undefined);
  assert.equal(m.predict(ys.slice(0, 30)).tests.curve.tested, 20);
  const next = m.predict(ys);
  assert.deepEqual([next.method, next.tests.curve.tested], ['curve', 50]);
  assert.ok(next.low < next.likely && next.likely < next.high);
  const jump = [...player(40, A, 0, 0.01), ...player(40, A - 0.5, 0, 0.01, 2)]; // a step isn't a curve
  assert.equal(m.predict(jump).method, 'recent');
});

test('each tested run is predicted from only the runs before it', () => {
  const ys = player(40, A, -0.05, 0.05);
  const seen = [];
  m.backtest(ys, (all, count) => { seen.push(count); return m.recentAverage(all, count); });
  assert.deepEqual(seen, Array.from({ length: 30 }, (_, i) => i + 10));
  const changed = [...ys.slice(0, 20), ...Array(20).fill(99)];
  assert.deepEqual(m.fitCurve(changed, 20), m.fitCurve(ys, 20));
});

test('the 80% range holds about 80% of next times', () => {
  let inside = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    const ys = player(101, A, -0.05, 0.07, seed * 7919);
    const { mu, s } = m.predict(ys.slice(0, 100));
    if (Math.abs(ys[100] - mu) <= 1.28 * s) inside++;
  }
  near(inside / 2000, 0.8, 0.03);
});

test('the normal CDF', () => {
  for (const [z, p] of [[0, 0.5], [1.281552, 0.9], [-1.281552, 0.1], [1.959964, 0.975], [-4, 3.167e-5]]) near(m.normCdf(z), p, 2e-7);
});

test('chances of going under a target', () => {
  const next = { mu: Math.log(60000), s: 0.07 };
  const even = m.chances(next, 60000, 0.5);
  near(even.ifFinished, 0.5, 1e-6);
  near(even.perStart, 0.25, 1e-6);
  near(even.within10, 1 - 0.75 ** 10, 1e-6);
  assert.equal(even.startsForHalf, 3);
  assert.equal(m.chances(next, 45000, 1).startsForHalf, null);
  assert.equal(m.chances(next, 60000, 0).startsForHalf, null);
  assert.deepEqual(m.chances({ mu: 1, s: 0 }, 100, 1), { ifFinished: 1, perStart: 1, within10: 1, startsForHalf: 1 });
});

test('runs until a target is typical, and each message', () => {
  const improving = player(100, A, -0.1, 0.001);
  const { runs } = m.runsUntilTypical(improving, 90000 * 200 ** -0.1); // typical at run 200
  near(runs, 100, 5);
  const message = (ys, target) => m.runsUntilTypical(ys, target).message;
  assert.equal(message(improving.slice(0, 29), 50000), 'Not enough runs yet');
  assert.equal(message(improving, 90000), 'Already typical');
  assert.equal(message(player(100, A, 0.1, 0.001), 50000), 'No clear improvement right now');
  assert.equal(message(player(100, A, -0.001, 0.2, 3), 50000), 'No clear improvement right now');
  assert.equal(message(improving, 20000), 'Too far ahead to predict');
});
