// Prediction. Pure. ln(time) = a + b ln(n) + noise, where n is the counted run number.
// ys is always the list of ln(ms), oldest first.

const Z80 = 1.28; // half of an 80% range, in standard deviations
const MIN_RUNS = 10;
export const MIN_CURVE_RUNS = 30;
export const NOT_YET = 'Not enough runs yet';

/**
 * Weighted least squares over the first `count` runs. Weights only fade old form, so
 * the errors treat every run as equally noisy.
 */
export function fitCurve(ys, count = ys.length) {
  const halfLife = Math.max(30, count / 4);
  const sum = (of) => {
    let total = 0;
    for (let i = 0; i < count; i++) total += of(i);
    return total;
  };
  const w = new Float64Array(count).map((_, i) => 0.5 ** ((count - 1 - i) / halfLife));
  const dx = new Float64Array(count).map((_, i) => Math.log(i + 1));
  const sw = sum((i) => w[i]);
  const mx = sum((i) => w[i] * dx[i]) / sw;
  const my = sum((i) => w[i] * ys[i]) / sw;
  for (let i = 0; i < count; i++) dx[i] -= mx;
  const sxx = sum((i) => w[i] * dx[i] ** 2);
  const pull = (i) => w[i] * dx[i] / sxx; // how much a run moves the slope
  const b = sum((i) => pull(i) * ys[i]);
  const ahead = Math.log(count + 1) - mx;
  // Variances of the slope and the next run, for a noise variance of 1.
  const slope = sum((i) => pull(i) ** 2);
  const next = 1 + sum((i) => (w[i] / sw + ahead * pull(i)) ** 2);
  // Unlike sw, this keeps the noise unbiased.
  const freedom = sw - sum((i) => w[i] ** 2) / sw - sxx * slope;
  const noise = Math.sqrt(sum((i) => w[i] * (ys[i] - my - b * dx[i]) ** 2) / freedom);
  return { a: my - b * mx, b, seB: noise * Math.sqrt(slope), mu: my + b * ahead, s: noise * Math.sqrt(next) };
}

/** The same from the last 20 of those runs. */
export function recentAverage(ys, count = ys.length) {
  const last = ys.slice(Math.max(0, count - 20), count);
  const n = last.length;
  const mu = last.reduce((sum, y) => sum + y, 0) / n;
  const squares = last.reduce((sum, y) => sum + (y - mu) ** 2, 0);
  return { mu, s: Math.sqrt(squares / (n - 1) * (1 + 1 / n)) };
}

/** Predicts the last 50 runs, each from only the runs before it. */
export function backtest(ys, method) {
  const from = Math.max(MIN_RUNS, ys.length - 50);
  const tested = ys.length - from;
  let error = 0;
  let inside = 0;
  for (let i = from; i < ys.length; i++) {
    const { mu, s } = method(ys, i);
    const miss = Math.abs(ys[i] - mu);
    error += miss / tested;
    if (miss <= Z80 * s) inside += 1 / tested;
  }
  return { tested, error, inside };
}

/** The next run, or null under 10 runs. From 30 it's from whichever method tested better. */
export function predict(ys) {
  if (ys.length < MIN_RUNS) return null;
  const range = ({ mu, s }, rest) => (
    { mu, s, likely: Math.exp(mu), low: Math.exp(mu - Z80 * s), high: Math.exp(mu + Z80 * s), ...rest });
  const recent = recentAverage(ys);
  if (ys.length < MIN_CURVE_RUNS) return range(recent, { method: 'recent' });
  const curve = fitCurve(ys);
  const tests = { curve: backtest(ys, fitCurve), recent: backtest(ys, recentAverage) };
  const better = tests.curve.error < tests.recent.error;
  return range(better ? curve : recent, { method: better ? 'curve' : 'recent', curve, tests });
}

/** Normal CDF: Abramowitz and Stegun 7.1.26, within 1.5e-7. */
export function normCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 1 - tail / 2 : tail / 2;
}

/** Chances of going under target. startsForHalf is null if out of reach. */
export function chances({ mu, s }, target, finishRate) {
  const gap = Math.log(target) - mu;
  const ifFinished = s > 0 ? normCdf(gap / s) : Number(gap > 0);
  const perStart = ifFinished * finishRate;
  const starts = Math.max(1, Math.ceil(Math.log(0.5) / Math.log1p(-perStart)));
  return { ifFinished, perStart, within10: 1 - (1 - perStart) ** 10, startsForHalf: starts <= 1000 ? starts : null };
}

/** Runs until target is the typical time on the curve: { runs } or { message }. */
export function runsUntilTypical(ys, target) {
  const N = ys.length;
  if (N < MIN_CURVE_RUNS) return { message: NOT_YET };
  const { a, b, seB, mu } = fitCurve(ys);
  if (mu < Math.log(target)) return { message: 'Already typical' };
  if (b + Z80 * seB >= 0) return { message: 'No clear improvement right now' };
  const runs = Math.ceil(Math.exp((Math.log(target) - a) / b) - N);
  return runs > 10 * N ? { message: 'Too far ahead to predict' } : { runs };
}
