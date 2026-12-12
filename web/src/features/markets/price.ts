// Market watch arithmetic. Pure, integers only: a price is US dollars per one
// unit of something, carried with 7 decimals (E7, Stellar's own precision),
// so nothing on this page is ever a float until the moment it is printed.

export const E7 = 10_000_000n;

/** A Reflector price at `decimals` → dollars per unit, E7. */
export function fromFeed(price: bigint, decimals: number): bigint {
  if (price <= 0n) throw new Error("A feed price is positive.");
  const scale = 10n ** BigInt(decimals);
  return decimals >= 7 ? price / (scale / E7) : price * (E7 / scale);
}

/**
 * What one unit of an asset costs, from a trade quote: `paid` dollars' worth
 * of USDC (base units, 7 decimals) bought `got` base units of it.
 */
export function fromTrade(paid: bigint, got: bigint): bigint | null {
  if (paid <= 0n || got <= 0n) return null;
  return (paid * E7) / got;
}

/** E7 → a fixed string, rounded half up: 10868000n, 4 → "1.0868". */
export function printE7(value: bigint, places: number): string {
  if (places < 0 || places > 7) throw new Error("0 to 7 places.");
  const step = 10n ** BigInt(7 - places);
  const rounded = (value + step / 2n) / step;
  const unit = 10n ** BigInt(places);
  const whole = rounded / unit;
  const frac = (rounded % unit).toString().padStart(places, "0");
  return places ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Enough places that a price says something and no more: a fraction of a
 * cent keeps seven ($0.0006137), a dollar four ($1.0830), a thousand two
 * ($47,561.06).
 */
export function placesFor(value: bigint): number {
  if (value < E7 / 100n) return 7;
  if (value >= 1_000n * E7) return 2;
  return 4;
}

/** Commas in the whole part: "47561.06" -> "47,561.06". */
export function grouped(printed: string): string {
  const [whole, frac] = printed.split(".");
  const g = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? g : `${g}.${frac}`;
}

/** The other way round: units of it one dollar buys, E7. */
export function invert(usdE7: bigint): bigint {
  if (usdE7 <= 0n) throw new Error("A price is positive.");
  return (E7 * E7) / usdE7;
}
