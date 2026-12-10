// Pricing in a local currency, settled in USD. Pure: no network, no clock of
// its own. The price comes from Reflector's fiat FX feed, whose shape was
// measured on testnet on 2026-12-09 (scripts/stellar/reflector-probe.mjs):
//
//   base()       → Other("USD")
//   decimals()   → 14
//   resolution() → 300 (a new price every five minutes)
//   lastprice(Other("EUR")) → { price: 108679057827918, timestamp }
//
// so `price / 10^decimals` is **US dollars per one unit of the local
// currency** (1 EUR = $1.0868). The feed lists exactly these fiat codes;
// IDR, TRY, PHP and CLP return None and are not offered. (XAU is on the
// feed too, but gold is not a currency an invoice is priced in.)
import { formatMinor } from "../invoices/money";

export const FX_CURRENCIES = [
  "EUR",
  "GBP",
  "CHF",
  "CAD",
  "MXN",
  "ARS",
  "BRL",
  "THB",
] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

export const isFxCurrency = (code: string): code is FxCurrency =>
  (FX_CURRENCIES as readonly string[]).includes(code);

/**
 * Hundredths of a local currency → US cents, rounded half up.
 *
 * Every currency here has two decimals, so `localMinor / 100` units at
 * `price / 10^decimals` dollars each is `localMinor · price / 10^decimals`
 * cents: the two factors of 100 cancel.
 */
export function localToUsdCents(
  localMinor: bigint,
  price: bigint,
  decimals: number,
): bigint {
  if (localMinor < 0n) throw new Error("A price cannot be negative.");
  if (price <= 0n) throw new Error("The oracle gave no usable price.");
  const den = 10n ** BigInt(decimals);
  return (localMinor * price * 2n + den) / (2n * den);
}

/** US cents → hundredths of a local currency at the same rate, rounded half up. */
export function usdCentsToLocal(
  usdCents: bigint,
  price: bigint,
  decimals: number,
): bigint {
  if (usdCents < 0n) throw new Error("An amount cannot be negative.");
  if (price <= 0n) throw new Error("The oracle gave no usable price.");
  const num = usdCents * 10n ** BigInt(decimals);
  return (num * 2n + price) / (2n * price);
}

/** True when a price is older than `maxAge` seconds, or stamped in the future. */
export function isStale(
  timestamp: number,
  now: number,
  maxAge: number,
): boolean {
  return now - timestamp > maxAge || timestamp > now + 300;
}

export type FxRecord = {
  currency: string;
  amountLocal: string;
  price: string;
  decimals: number;
  timestamp: number;
  oracle: string;
};

/** "1,250.00 MXN ≈ $63.01 · Reflector rate at 14:05 UTC, 9 Dec" */
export function fxLine(fx: FxRecord, totalMinor: string): string {
  const at = new Date(fx.timestamp * 1000);
  const hh = String(at.getUTCHours()).padStart(2, "0");
  const mm = String(at.getUTCMinutes()).padStart(2, "0");
  const day = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const local = formatMinor(
    BigInt(fx.amountLocal.replace(".", "")),
    fx.currency,
  );
  return `${local} ≈ ${formatMinor(BigInt(totalMinor), "USD")} · Reflector rate at ${hh}:${mm} UTC, ${day}`;
}
