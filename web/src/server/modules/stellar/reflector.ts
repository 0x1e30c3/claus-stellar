import "server-only";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  type FxCurrency,
  isFxCurrency,
  isStale,
} from "../../../features/stellar/fx";
import { simulateView } from "./rpc";
import { stellarConfig } from "./stellar.config";
import { StellarOffError, TxFailedError } from "./stellar.errors";

// Reflector's fiat FX feed, read by simulation: free, no key, no fee.
// `lastprice(Other(symbol))` returns Option<PriceData{price, timestamp}>;
// a None, a price of zero or one older than REFLECTOR_MAX_AGE_SECONDS is a
// refusal with a sentence, never a guess.

export type Quote = {
  currency: FxCurrency;
  price: bigint;
  decimals: number;
  timestamp: number;
  oracle: string;
};

const other = (symbol: string) =>
  xdr.ScVal.scvVec([
    nativeToScVal("Other", { type: "symbol" }),
    nativeToScVal(symbol, { type: "symbol" }),
  ]);

let decimalsCache: { oracle: string; decimals: number } | null = null;

async function feedDecimals(oracle: string): Promise<number> {
  if (decimalsCache?.oracle === oracle) return decimalsCache.decimals;
  const decimals = Number(await simulateView(oracle, "decimals", []));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 38)
    throw new TxFailedError("Reflector answered with no usable precision.");
  decimalsCache = { oracle, decimals };
  return decimals;
}

export async function quote(
  currency: string,
  now = Date.now(),
): Promise<Quote> {
  const c = stellarConfig();
  if (!c) throw new StellarOffError();
  if (!isFxCurrency(currency))
    throw new TxFailedError(
      `Reflector has no ${currency} price to convert with.`,
    );
  const [decimals, raw] = await Promise.all([
    feedDecimals(c.reflectorFx),
    simulateView(c.reflectorFx, "lastprice", [other(currency)]),
  ]);
  const data = raw as { price?: unknown; timestamp?: unknown } | null;
  if (!data || typeof data.price !== "bigint" || data.price <= 0n)
    throw new TxFailedError(`Reflector has no current ${currency} price.`);
  const timestamp = Number(data.timestamp);
  if (isStale(timestamp, Math.floor(now / 1000), c.reflectorMaxAgeSeconds))
    throw new TxFailedError(
      `Reflector's ${currency} price is too old to bill with. Try again later, or price in USD.`,
    );
  return {
    currency,
    price: data.price,
    decimals,
    timestamp,
    oracle: c.reflectorFx,
  };
}
