import "server-only";
import { E7, fromFeed, fromTrade } from "../../../features/markets/price";
import { FX_CURRENCIES, type FxCurrency } from "../../../features/stellar/fx";
import { quote } from "./reflector";
import { dexQuote } from "./rpc";
import { savingsVenues } from "./savings/savings.service";
import { stellarConfig } from "./stellar.config";

// Market watch: prices a person can check for themselves, from two places
// and nowhere else. Currencies come from Reflector's on-chain oracle (the
// same feed invoices are priced with); assets come from what Stellar's own
// order book would pay right now for a sample of USDC. A source that fails
// is said on its row with its sentence; it never stops the rest, and nothing
// is filled in from elsewhere.

const CURRENCY_NAMES: Record<FxCurrency, string> = {
  EUR: "Euro",
  GBP: "British pound",
  CHF: "Swiss franc",
  CAD: "Canadian dollar",
  MXN: "Mexican peso",
  ARS: "Argentine peso",
  BRL: "Brazilian real",
  THB: "Thai baht",
};

/** What the order book is asked to fill: 100 USDC, in base units. */
const SAMPLE_USDC = 100n * E7;

export type CurrencyRow = {
  code: FxCurrency;
  name: string;
  /** Dollars per one unit, E7, as a string. Null when the feed would not say. */
  usdE7: string | null;
  /** When the oracle last published it, unix seconds. */
  timestamp: number | null;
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
      oracle: string;
      sampleUnits: string;
      checkedAt: string;
      currencies: CurrencyRow[];
      assets: AssetRow[];
    };

const sentence = (e: unknown) =>
  e instanceof Error ? e.message : "That source did not answer.";

async function currencyRow(code: FxCurrency): Promise<CurrencyRow> {
  const name = CURRENCY_NAMES[code];
  try {
    const q = await quote(code);
    return {
      code,
      name,
      usdE7: fromFeed(q.price, q.decimals).toString(),
      timestamp: q.timestamp,
      reason: null,
    };
  } catch (e) {
    return { code, name, usdE7: null, timestamp: null, reason: sentence(e) };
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
  const [currencies, assets] = await Promise.all([
    Promise.all(FX_CURRENCIES.map(currencyRow)),
    Promise.all([assetRow("XLM", "Stellar lumens", usdc, "native"), ...bonds]),
  ]);
  return {
    available: true,
    network: c.network,
    oracle: c.reflectorFx,
    sampleUnits: SAMPLE_USDC.toString(),
    checkedAt: new Date().toISOString(),
    currencies,
    assets,
  };
}
