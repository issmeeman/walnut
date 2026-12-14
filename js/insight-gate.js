/** A slice has to clear every one of these before it can appear on the glance screen. */
export const GATE = {
  minN: 8,
  maxP: 0.05,
  minDiff: 5,
  minPooled: 3,
};

export const THIN_HOUR = 8;

/**
 * Two-sided permutation test on the per-dash rate, plus a time-weighted
 * difference that points the same way. Small slices and $1 wobbles fail.
 */
export function passesGate({ n, diff, p, pooledDiff }) {
  if (!(n >= GATE.minN)) return false;
  if (!(p < GATE.maxP)) return false;
  if (!(Math.abs(diff) >= GATE.minDiff)) return false;
  if (!(Math.abs(pooledDiff) >= GATE.minPooled)) return false;
  if (Math.sign(pooledDiff) !== Math.sign(diff)) return false;
  return true;
}
