import { E7, invert } from "../markets/price";

// Gaian's indicative rates beside Reflector's. Integers only, at 7 decimals,
// like the rest of Markets. A rate is local currency per 1 USDC.

/** "25805.0000" → E7. Null for anything that is not a plain positive decimal. */
export function rateE7(text: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!m) return null;
  const v = BigInt(m[1]) * E7 + BigInt((m[2] ?? "").padEnd(7, "0"));
  return v > 0n ? v : null;
}

/**
 * How far below the market Gaian's rate is, in basis points: positive when a
 * dollar fetches less through Gaian than Reflector says it is worth. `usdE7`
 * is Reflector's dollars per one unit of the currency.
 */
export function gapBps(gaianE7: bigint, usdE7: bigint): number {
  const market = invert(usdE7);
  return Number(((market - gaianE7) * 10_000n) / market);
}
