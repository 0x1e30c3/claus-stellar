import "server-only";
import {
  type Candle,
  candles,
  changeBps,
  type HorizonCandle,
  type HorizonLevel,
  type HorizonTrade,
  history,
  type Level,
  levels,
  type Point,
  type Summary,
  spreadBps,
  summarise,
  type Trade,
  trades,
} from "../../../features/markets/book";
import { E7, fromFeed, fromTrade } from "../../../features/markets/price";
import { feedHistory, feedPrices } from "./reflector";
import { dexMarket, dexQuote } from "./rpc";
import { savingsVenues } from "./savings/savings.service";
import { stellarConfig } from "./stellar.config";

// Market watch: prices a person can check for themselves, from two kinds of
// place and nowhere else. Currencies and crypto come from Reflector's
// on-chain oracles (the fiat feed is the one invoices are priced with), each
// listing its own symbols; Stellar assets come from what the order book
// would pay right now for a sample of USDC. A source that fails
// is said on its row with its sentence; it never stops the rest, and nothing
// is filled in from elsewhere.

// What each symbol is called. A symbol not here is shown by its code alone:
// the list of symbols comes from the feed, not from this map.
const NAMES: Record<string, string> = {
  EUR: "Euro",
  GBP: "British pound",
  CHF: "Swiss franc",
  CAD: "Canadian dollar",
  MXN: "Mexican peso",
  ARS: "Argentine peso",
  BRL: "Brazilian real",
  THB: "Thai baht",
  XAU: "Gold, one troy ounce",
  BTC: "Bitcoin",
  ETH: "Ether",
  USDT: "Tether",
  USDC: "USD Coin",
  XRP: "XRP",
  SOL: "Solana",
  ADA: "Cardano",
  AVAX: "Avalanche",
  DOT: "Polkadot",
  MATIC: "Polygon",
  LINK: "Chainlink",
  DAI: "Dai",
  ATOM: "Cosmos",
  XLM: "Stellar lumens",
  UNI: "Uniswap",
  EURC: "Euro Coin",
};

/** Crypto trades around the clock: an hour-old price is not a price now. */
const CRYPTO_MAX_AGE_SECONDS = 3_600;

/** What the order book is asked to fill: 100 USDC, in base units. */
const SAMPLE_USDC = 100n * E7;

export type PriceRow = {
  code: string;
  name: string;
  /** Dollars per one unit, E7, as a string. Null when the feed would not say. */
  usdE7: string | null;
  /** When the oracle last published it, unix seconds. */
  timestamp: number | null;
  reason: string | null;
};

/** One Reflector feed: its contract, what it priced, or why it said nothing. */
export type FeedSection = {
  oracle: string;
  rows: PriceRow[];
  reason: string | null;
};

export type AssetRow = {
  symbol: string;
  name: string;
  /** "native" or CODE:ISSUER, for the explorer link. */
  asset: string;
  usdE7: string | null;
  /** How much of it the sample bought, as the order book quoted. */
  boughtUnits: string | null;
  reason: string | null;
};

export type MarketWatch =
  | { available: false; reason: string }
  | {
      available: true;
      network: "testnet" | "mainnet";
      sampleUnits: string;
      checkedAt: string;
      currencies: FeedSection;
      crypto: FeedSection;
      assets: AssetRow[];
    };

const sentence = (e: unknown) =>
  e instanceof Error ? e.message : "That source did not answer.";

async function feedSection(
  oracle: string,
  maxAge: number,
): Promise<FeedSection> {
  try {
    const rows = (await feedPrices(oracle, maxAge)).map(
      (r): PriceRow => ({
        code: r.symbol,
        name: NAMES[r.symbol] ?? r.symbol,
        usdE7:
          r.price === null ? null : fromFeed(r.price, r.decimals).toString(),
        timestamp: r.timestamp,
        reason: r.reason,
      }),
    );
    return { oracle, rows, reason: null };
  } catch (e) {
    return { oracle, rows: [], reason: sentence(e) };
  }
}

async function assetRow(
  symbol: string,
  name: string,
  usdc: string,
  asset: string,
): Promise<AssetRow> {
  try {
    const q = await dexQuote(usdc, SAMPLE_USDC, asset);
    const price = q ? fromTrade(SAMPLE_USDC, q.units) : null;
    if (!q || price === null)
      return {
        symbol,
        name,
        asset,
        usdE7: null,
        boughtUnits: null,
        reason: "The order book has nobody selling it for USDC right now.",
      };
    return {
      symbol,
      name,
      asset,
      usdE7: price.toString(),
      boughtUnits: q.units.toString(),
      reason: null,
    };
  } catch (e) {
    return {
      symbol,
      name,
      asset,
      usdE7: null,
      boughtUnits: null,
      reason: sentence(e),
    };
  }
}

export async function marketWatch(): Promise<MarketWatch> {
  const c = stellarConfig();
  if (!c)
    return {
      available: false,
      reason: "This deployment has not turned the Stellar rail on.",
    };
  const usdc = `USDC:${c.usdcIssuer}`;
  // A bond on offer as a savings venue is priced from the same market the
  // venue would buy it in, with the USDC that venue spends.
  const bonds = savingsVenues()
    .filter((v) => v.kind === "bond")
    .map((v) => {
      const [code] = v.contract.split(":");
      return assetRow(code, v.name, v.asset, v.contract);
    });
  const [currencies, crypto, assets] = await Promise.all([
    feedSection(c.reflectorFx, c.reflectorMaxAgeSeconds),
    feedSection(c.reflectorCex, CRYPTO_MAX_AGE_SECONDS),
    Promise.all([assetRow("XLM", "Stellar lumens", usdc, "native"), ...bonds]),
  ]);
  return {
    available: true,
    network: c.network,
    sampleUnits: SAMPLE_USDC.toString(),
    checkedAt: new Date().toISOString(),
    currencies,
    crypto,
    assets,
  };
}

// --- One market, in detail -------------------------------------------------

export type MarketRef = { source: "fx" | "crypto" | "dex"; code: string };

export type MarketDetail =
  | { available: false; reason: string }
  | {
      available: true;
      kind: "oracle";
      network: "testnet" | "mainnet";
      source: "fx" | "crypto";
      code: string;
      name: string;
      oracle: string;
      /** Oldest first. */
      points: Point[];
      /** First to last point, basis points. */
      changeBps: string | null;
      /** How many hours back the feed still answered. */
      hoursKept: number;
      checkedAt: string;
      reason: string | null;
    }
  | {
      available: true;
      kind: "dex";
      network: "testnet" | "mainnet";
      code: string;
      name: string;
      /** "native" or CODE:ISSUER, as the explorer wants it. */
      base: string;
      counter: string;
      counterCode: string;
      bids: Level[];
      asks: Level[];
      spreadBps: string | null;
      trades: Trade[];
      candles: Candle[];
      day: Summary;
      checkedAt: string;
      reason: string | null;
    };

/** The DEX markets this page offers, by code: the same list as the watch. */
function dexMarkets(usdc: string) {
  const list = new Map<
    string,
    { name: string; base: string; counter: string }
  >();
  list.set("XLM", { name: "Stellar lumens", base: "native", counter: usdc });
  for (const v of savingsVenues())
    if (v.kind === "bond") {
      const [code] = v.contract.split(":");
      list.set(code, { name: v.name, base: v.contract, counter: v.asset });
    }
  return list;
}

export async function marketDetail(ref: MarketRef): Promise<MarketDetail> {
  const c = stellarConfig();
  if (!c)
    return {
      available: false,
      reason: "This deployment has not turned the Stellar rail on.",
    };
  const checkedAt = new Date().toISOString();

  if (ref.source === "dex") {
    // The code chooses a market from our own list; it is never turned into
    // an asset by itself, so a guessed code finds nothing.
    const m = dexMarkets(`USDC:${c.usdcIssuer}`).get(ref.code);
    if (!m)
      return {
        available: false,
        reason: `${ref.code} is not one of the markets this page reads.`,
      };
    const counterCode =
      m.counter === "native" ? "XLM" : m.counter.split(":")[0];
    const empty = {
      available: true as const,
      kind: "dex" as const,
      network: c.network,
      code: ref.code,
      name: m.name,
      base: m.base,
      counter: m.counter,
      counterCode,
      checkedAt,
    };
    try {
      const raw = await dexMarket(m.base, m.counter);
      const bids = levels("bids", raw.bids as HorizonLevel[]);
      const asks = levels("asks", raw.asks as HorizonLevel[]);
      const hourly = candles(raw.candles as HorizonCandle[]);
      const spread =
        bids[0] && asks[0]
          ? spreadBps(BigInt(bids[0].priceE7), BigInt(asks[0].priceE7))
          : null;
      return {
        ...empty,
        bids,
        asks,
        spreadBps: spread === null ? null : spread.toString(),
        trades: trades(raw.trades as HorizonTrade[]),
        candles: hourly,
        day: summarise(hourly),
        reason: null,
      };
    } catch (e) {
      return {
        ...empty,
        bids: [],
        asks: [],
        spreadBps: null,
        trades: [],
        candles: [],
        day: summarise([]),
        reason: sentence(e),
      };
    }
  }

  const oracle = ref.source === "fx" ? c.reflectorFx : c.reflectorCex;
  const base = {
    available: true as const,
    kind: "oracle" as const,
    network: c.network,
    source: ref.source,
    code: ref.code,
    name: NAMES[ref.code] ?? ref.code,
    oracle,
    checkedAt,
  };
  try {
    const { decimals, points } = await feedHistory(oracle, ref.code);
    const ordered = history(
      points.map((p) => ({
        t: p.t,
        priceE7: fromFeed(p.price, decimals).toString(),
      })),
    );
    if (ordered.length === 0)
      return {
        ...base,
        points: [],
        changeBps: null,
        hoursKept: 0,
        reason: `Reflector has no recent price for ${ref.code}.`,
      };
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const change = changeBps(BigInt(first.priceE7), BigInt(last.priceE7));
    return {
      ...base,
      points: ordered,
      changeBps: change === null ? null : change.toString(),
      hoursKept: Math.round((last.t - first.t) / 3600),
      reason: null,
    };
  } catch (e) {
    return {
      ...base,
      points: [],
      changeBps: null,
      hoursKept: 0,
      reason: sentence(e),
    };
  }
}
