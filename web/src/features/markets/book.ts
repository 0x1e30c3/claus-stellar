// A market's detail, read from what Horizon and Reflector report. Pure and
// integers only, like the rest of `features/markets`: Horizon gives each
// price as an exact fraction (`price_r: {n, d}`), and that fraction is what
// is used here, not the rounded decimal string beside it.

import { E7 } from "./price";

/** Units of 7 decimals: the precision of every amount on Stellar. */
export type Units = bigint;

/** A Horizon 7-decimal string ("12.3456789") as integer units. */
export function units(amount: string): Units {
  if (!/^\d+(\.\d{1,7})?$/.test(amount))
    throw new Error(`Not an amount: ${amount}`);
  const [whole, frac = ""] = amount.split(".");
  return BigInt(whole) * E7 + BigInt(frac.padEnd(7, "0"));
}

/** An exact Horizon price `{n, d}` as E7, rounded down. */
export function ratioE7(r: { n: string | number; d: string | number }): bigint {
  const n = BigInt(r.n);
  const d = BigInt(r.d);
  if (n <= 0n || d <= 0n) throw new Error("A price is positive.");
  return (n * E7) / d;
}

export type HorizonLevel = {
  price_r: { n: number | string; d: number | string };
  amount: string;
};

export type Level = {
  /** Counter per base, E7. */
  priceE7: string;
  /** How much of the base asset sits at this price. */
  baseUnits: string;
  /** The base asset from the best price down to and including this one. */
  depthUnits: string;
};

/**
 * One side of a Horizon order book, in base units. Horizon writes an ask's
 * amount in the asset being sold (the base) and a bid's in the asset paid
 * with (the counter), so a bid is turned back into base at its own exact
 * price before anything is added up; otherwise the two sides would be in
 * different units and the depth would compare nothing with nothing.
 */
export function levels(
  side: "bids" | "asks",
  raw: HorizonLevel[],
  limit = 12,
): Level[] {
  let depth = 0n;
  return raw.slice(0, limit).map((l) => {
    const n = BigInt(l.price_r.n);
    const d = BigInt(l.price_r.d);
    const amount = units(l.amount);
    const base = side === "asks" ? amount : (amount * d) / n;
    depth += base;
    return {
      priceE7: ratioE7(l.price_r).toString(),
      baseUnits: base.toString(),
      depthUnits: depth.toString(),
    };
  });
}

/** The gap between the best bid and ask, in basis points of the ask. */
export function spreadBps(bidE7: bigint, askE7: bigint): bigint | null {
  if (bidE7 <= 0n || askE7 <= 0n || askE7 < bidE7) return null;
  return ((askE7 - bidE7) * 10_000n) / askE7;
}

/** From `from` to `to`, in basis points of `from`, rounded toward zero. */
export function changeBps(from: bigint, to: bigint): bigint | null {
  if (from <= 0n) return null;
  return ((to - from) * 10_000n) / from;
}

export type HorizonTrade = {
  id: string;
  ledger_close_time: string;
  base_amount: string;
  counter_amount: string;
  base_is_seller: boolean;
  price?: { n: number | string; d: number | string };
};

export type Trade = {
  id: string;
  at: string;
  /** Whether the taker bought the base asset or sold it. */
  side: "buy" | "sell";
  priceE7: string;
  baseUnits: string;
  counterUnits: string;
};

/**
 * Horizon's trades, newest first. `base_is_seller` says the offer that was
 * already on the book was selling the base, so the taker who crossed it
 * bought: that is the side a person means by "someone bought".
 */
export function trades(raw: HorizonTrade[]): Trade[] {
  return raw.map((t) => {
    const base = units(t.base_amount);
    const counter = units(t.counter_amount);
    const price = t.price
      ? ratioE7(t.price)
      : base > 0n
        ? (counter * E7) / base
        : 0n;
    return {
      id: t.id,
      at: t.ledger_close_time,
      side: t.base_is_seller ? "buy" : "sell",
      priceE7: price.toString(),
      baseUnits: base.toString(),
      counterUnits: counter.toString(),
    };
  });
}

export type HorizonCandle = {
  timestamp: string | number;
  trade_count: string | number;
  base_volume: string;
  counter_volume: string;
  open_r: { n: number | string; d: number | string };
  high_r: { n: number | string; d: number | string };
  low_r: { n: number | string; d: number | string };
  close_r: { n: number | string; d: number | string };
};

export type Candle = {
  /** Start of the hour, unix seconds. */
  t: number;
  openE7: string;
  highE7: string;
  lowE7: string;
  closeE7: string;
  baseUnits: string;
  trades: number;
};

/** Horizon's trade aggregations, oldest first, whatever order they came in. */
export function candles(raw: HorizonCandle[]): Candle[] {
  return raw
    .map((c) => ({
      t: Math.floor(Number(c.timestamp) / 1000),
      openE7: ratioE7(c.open_r).toString(),
      highE7: ratioE7(c.high_r).toString(),
      lowE7: ratioE7(c.low_r).toString(),
      closeE7: ratioE7(c.close_r).toString(),
      baseUnits: units(c.base_volume).toString(),
      trades: Number(c.trade_count),
    }))
    .sort((a, b) => a.t - b.t);
}

export type Summary = {
  highE7: string | null;
  lowE7: string | null;
  baseUnits: string;
  trades: number;
  /** First open to last close, basis points; null without two figures. */
  changeBps: string | null;
};

/** What a run of candles adds up to. Nothing is said about an empty run. */
export function summarise(cs: Candle[]): Summary {
  if (cs.length === 0)
    return {
      highE7: null,
      lowE7: null,
      baseUnits: "0",
      trades: 0,
      changeBps: null,
    };
  let high = BigInt(cs[0].highE7);
  let low = BigInt(cs[0].lowE7);
  let volume = 0n;
  let count = 0;
  for (const c of cs) {
    const h = BigInt(c.highE7);
    const l = BigInt(c.lowE7);
    if (h > high) high = h;
    if (l < low) low = l;
    volume += BigInt(c.baseUnits);
    count += c.trades;
  }
  const change = changeBps(
    BigInt(cs[0].openE7),
    BigInt(cs[cs.length - 1].closeE7),
  );
  return {
    highE7: high.toString(),
    lowE7: low.toString(),
    baseUnits: volume.toString(),
    trades: count,
    changeBps: change === null ? null : change.toString(),
  };
}

export type Point = { t: number; priceE7: string };

/**
 * An oracle's history, oldest first, with each timestamp once: the hourly
 * reads and the recent five-minute ones overlap, and a point the feed
 * reported twice must not be drawn twice.
 */
export function history(points: Point[]): Point[] {
  const seen = new Map<number, Point>();
  for (const p of points) seen.set(p.t, p);
  return [...seen.values()].sort((a, b) => a.t - b.t);
}

/** The highest and lowest of a run of points; null for an empty run. */
export function extent(
  points: Point[],
): { highE7: string; lowE7: string } | null {
  if (points.length === 0) return null;
  let high = BigInt(points[0].priceE7);
  let low = high;
  for (const p of points) {
    const v = BigInt(p.priceE7);
    if (v > high) high = v;
    if (v < low) low = v;
  }
  return { highE7: high.toString(), lowE7: low.toString() };
}

/** Where a market lives in this app: `fx-EUR`, `crypto-BTC`, `dex-XLM`. */
export function marketSlug(source: "fx" | "crypto" | "dex", code: string) {
  return `${source}-${code}`;
}

/** The reverse of `marketSlug`, or null for anything it did not write. */
export function parseMarketSlug(
  slug: string,
): { source: "fx" | "crypto" | "dex"; code: string } | null {
  const m = /^(fx|crypto|dex)-([A-Z0-9]{1,12})$/.exec(slug);
  return m ? { source: m[1] as "fx" | "crypto" | "dex", code: m[2] } : null;
}
