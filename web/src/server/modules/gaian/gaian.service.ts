import "server-only";
import { countryName } from "../../../features/gaian/countries";
import { rateE7 } from "../../../features/gaian/rates";
import { gaian, gaianConfig, isSandbox } from "./gaian.client";
import { GaianError } from "./gaian.errors";

// Gaian: USDC on Stellar out to local money (GAIAN.md). This file holds what
// the dashboard asks of it; the client holds how it is asked.

export type CashOutRate = {
  country: string;
  name: string;
  currency: string;
  /** Local currency per 1 USDC, E7. Indicative: only a quote binds. */
  rateE7: string;
  capturedAt: string;
};

export type CashOutRates =
  | { available: false; reason: string }
  | {
      available: true;
      sandbox: boolean;
      rates: CashOutRate[];
      /** Gaian's answer could not be read for these, so they are left out and said. */
      unreadable: string[];
    };

type RateAnswer = {
  indicativeOnly: boolean;
  rates: {
    country: string;
    fiatCurrency: string;
    settlementCurrency: string;
    exchangeRate: string;
    capturedAt: string;
  }[];
};

/**
 * Gaian's indicative rate for every country it pays out to right now. Which
 * countries appear is Gaian's answer, never a list kept here: a country it
 * leaves out is one it cannot quote at this moment.
 */
export async function cashOutRates(): Promise<CashOutRates> {
  const c = gaianConfig();
  if (!c)
    return {
      available: false,
      reason: "Cash-out through Gaian is not set up on this deployment.",
    };
  let answer: RateAnswer;
  try {
    answer = await gaian<RateAnswer>("GET", "/api/v2/exchange-rate");
  } catch (e) {
    if (e instanceof GaianError) return { available: false, reason: e.message };
    throw e;
  }
  const rates: CashOutRate[] = [];
  const unreadable: string[] = [];
  for (const r of answer?.rates ?? []) {
    const v = r.settlementCurrency === "USDC" ? rateE7(r.exchangeRate) : null;
    if (v === null) {
      unreadable.push(r.country);
      continue;
    }
    rates.push({
      country: r.country,
      name: countryName(r.country),
      currency: r.fiatCurrency,
      rateE7: v.toString(),
      capturedAt: r.capturedAt,
    });
  }
  rates.sort((a, b) => a.name.localeCompare(b.name));
  return { available: true, sandbox: isSandbox(c), rates, unreadable };
}
