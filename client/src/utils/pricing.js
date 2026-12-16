/**
 * Computes retail/reseller USDT price from a base cost + profit margin %,
 * rounded down to the nearest 0.01 USDT (minimum 0.01 USDT).
 */
export function calcFloorCentUsdt(baseUsdt, pct = 0) {
  const b = Number(baseUsdt);
  const p = Number(pct);
  if (!Number.isFinite(b) || b <= 0) return 0.01;
  const m = Number.isFinite(p) ? p : 0;
  const exact = Number((b * (1 + m / 100)).toFixed(6));
  const cents = Math.floor(Number((exact * 100).toFixed(6)));
  return Math.max(0.01, Number((cents / 100).toFixed(2)));
}
