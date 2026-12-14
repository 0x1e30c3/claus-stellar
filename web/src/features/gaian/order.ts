// Gaian's quote and order answers, read into what Claus will hold them to.
//
// Pure. A field we need and cannot read is a refusal with a sentence, not a
// default: an order whose amount, asset or deposit address is unreadable is
// not one anybody should be asked to sign.

import { settlementUnits } from "./checkOrder";

/** Stellar's chain id at Gaian. */
export const STELLAR_CHAIN_ID = 148;

export type QuoteAnswer = {
  quoteId: string;
  fiatAmount: number;
  fiatCurrency: string;
  settlementAmount: string;
  settlementCurrency: string;
  chainId: number;
  exchangeRate: string;
  protocolFeeUsd: string;
  minimumFeeUsd: string;
  tenantFeeUsd: string;
  settlementBaseUsd: string;
  expiresAt: string;
  qrInfo: {
    country: string;
    beneficiaryName: string;
    bankName?: string;
    accountNumber?: string;
  };
};

export type OrderAnswer = {
  orderId: string;
  status: number;
  statusLabel: string;
  chainId: number;
  depositAddress: string;
  encodedTransaction: string;
  expiresAt: string;
  memo?: string;
  sourceAsset?: string;
  sendMax?: string;
  settlementAmount: string;
  settlementCurrency: string;
  tokenAddress: string;
  settlementAmountBaseUnits: string;
};

/** A decimal with at most seven places, as Stellar base units; null if not one. */
export function decimalUnits(text: string | undefined): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec((text ?? "").trim());
  if (!m) return null;
  return BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
}

/** Stellar base units as a decimal, trailing zeros dropped. */
export function unitsText(units: bigint): string {
  const whole = units / 10_000_000n;
  const frac = (units % 10_000_000n)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export type ReadQuote =
  | {
      ok: true;
      quoteId: string;
      country: string;
      fiatAmount: string;
      fiatCurrency: string;
      units: bigint;
      exchangeRate: string;
      fees: Record<string, string>;
      beneficiaryName: string | null;
      bankName: string | null;
      expiresAt: Date;
    }
  | { ok: false; reason: string };

export function readQuote(q: Partial<QuoteAnswer> | null): ReadQuote {
  const bad = (reason: string): ReadQuote => ({ ok: false, reason });
  if (!q?.quoteId) return bad("Gaian did not return a quote.");
  if (q.chainId !== STELLAR_CHAIN_ID || q.settlementCurrency !== "USDC")
    return bad("Gaian quoted something other than USDC on Stellar.");
  const units = decimalUnits(q.settlementAmount);
  if (units === null || units <= 0n)
    return bad("Gaian's quote has no amount we can read.");
  const expiresAt = new Date(q.expiresAt ?? "");
  if (Number.isNaN(expiresAt.getTime()))
    return bad("Gaian's quote has no expiry we can read.");
  if (typeof q.fiatAmount !== "number" || !q.fiatCurrency)
    return bad("Gaian's quote does not say what the recipient gets.");
  return {
    ok: true,
    quoteId: q.quoteId,
    country: q.qrInfo?.country ?? "",
    fiatAmount: String(q.fiatAmount),
    fiatCurrency: q.fiatCurrency,
    units,
    exchangeRate: String(q.exchangeRate ?? ""),
    fees: {
      protocolFeeUsd: String(q.protocolFeeUsd ?? "0"),
      minimumFeeUsd: String(q.minimumFeeUsd ?? "0"),
      tenantFeeUsd: String(q.tenantFeeUsd ?? "0"),
      settlementBaseUsd: String(q.settlementBaseUsd ?? ""),
    },
    beneficiaryName: q.qrInfo?.beneficiaryName?.slice(0, 120) || null,
    bankName: q.qrInfo?.bankName?.slice(0, 120) || null,
    expiresAt,
  };
}

export type ReadOrder =
  | {
      ok: true;
      orderId: string;
      status: number;
      statusLabel: string;
      depositAddress: string;
      xdr: string;
      memo: string;
      units: bigint;
      expiresAt: Date;
      /** Set when paying with XLM: the most the path payment may spend. */
      sendMaxUnits: bigint | null;
    }
  | { ok: false; reason: string };

/**
 * The order, held to the quote it was placed from and to our own USDC. The
 * transaction inside it is checked separately (checkOrder.ts); this is the
 * envelope around it.
 */
export function readOrder(
  o: Partial<OrderAnswer> | null,
  want: {
    usdc: string;
    quotedUnits: bigint;
    payWith: "USDC" | "XLM";
    /** When configured: the one address every Stellar order pays into. */
    depositAddress?: string;
  },
): ReadOrder {
  const bad = (reason: string): ReadOrder => ({ ok: false, reason });
  if (!o?.orderId || !o.encodedTransaction)
    return bad("Gaian did not return an order to sign.");
  if (o.chainId !== STELLAR_CHAIN_ID || o.settlementCurrency !== "USDC")
    return bad("Gaian's order is not USDC on Stellar.");
  if (o.tokenAddress !== want.usdc)
    return bad(
      "Gaian's order settles in a different USDC from the one this deployment uses. Nothing was signed.",
    );
  const units = settlementUnits(
    o.settlementAmount ?? "",
    o.settlementAmountBaseUnits ?? "",
  );
  if (units === null)
    return bad("Gaian's order states its amount two ways that do not agree.");
  if (units !== want.quotedUnits)
    return bad(
      "Gaian's order asks for a different amount from the quote you were shown. Nothing was signed.",
    );
  if (!o.depositAddress || !/^G[A-Z2-7]{55}$/.test(o.depositAddress))
    return bad("Gaian's order has no deposit address we can read.");
  if (want.depositAddress && o.depositAddress !== want.depositAddress)
    return bad(
      "Gaian's order pays into an address this deployment does not know as Gaian's. Nothing was signed.",
    );
  if (!o.memo)
    return bad("Gaian's order has no memo, so it could not be matched.");
  const expiresAt = new Date(o.expiresAt ?? "");
  if (Number.isNaN(expiresAt.getTime()))
    return bad("Gaian's order has no expiry we can read.");
  let sendMaxUnits: bigint | null = null;
  if (want.payWith === "XLM") {
    sendMaxUnits = decimalUnits(o.sendMax);
    if (sendMaxUnits === null || sendMaxUnits <= 0n)
      return bad("Gaian's order does not say how much XLM it may spend.");
  }
  return {
    ok: true,
    orderId: o.orderId,
    status: typeof o.status === "number" ? o.status : 0,
    statusLabel: o.statusLabel ?? "",
    depositAddress: o.depositAddress,
    xdr: o.encodedTransaction,
    memo: o.memo,
    units,
    expiresAt,
    sendMaxUnits,
  };
}
