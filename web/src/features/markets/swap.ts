// A swap on the Stellar DEX, from the owner's own wallet to itself. Pure:
// the limits, the arithmetic and the check of a signed trade, so the screen,
// the service and the tests all hold the same rules. Integers throughout;
// every amount is in units of 7 decimals, Stellar's own precision.
//
// What it is not: a move of Claus money. Balances in Claus sit inside the
// contract; a swap trades what is in the wallet, which the books never
// counted, so nothing here is posted to the ledger.

import { E7 } from "./price";

export type SwapSide = "buy" | "sell";

/** How far the fill may fall below the quote it was built from. */
export const SLIPPAGE_CHOICES_BPS = [50, 100, 300] as const;
export type SlippageBps = (typeof SLIPPAGE_CHOICES_BPS)[number];
export const DEFAULT_SLIPPAGE_BPS: SlippageBps = 100;

/** One lumen, and Stellar's base reserve: each entry an account holds locks half of one. */
const XLM = E7;
const BASE_RESERVE = XLM / 2n;
/** Kept back for fees, so selling "everything" does not leave a wallet that cannot sign. */
export const FEE_HEADROOM = XLM / 10n;

/** The least a trade may deliver: the quote, less the slippage allowed. */
export function minOut(quoted: bigint, bps: number): bigint {
  if (quoted <= 0n) return 0n;
  if (bps < 0 || bps >= 10_000) throw new Error("Slippage is 0 to 99.99%.");
  return (quoted * BigInt(10_000 - bps)) / 10_000n;
}

/**
 * The lumens a wallet can trade away. An account must keep
 * (2 + entries + sponsoring − sponsored) × 0.5 XLM, the network refuses to
 * spend below that, and a little more is kept for the fee. Never negative.
 */
export function spendableXlm(input: {
  balance: bigint;
  subentries: number;
  sponsoring?: number;
  sponsored?: number;
  /** Lumens already promised to open offers on the DEX. */
  sellingLiabilities?: bigint;
}): bigint {
  const entries =
    2 + input.subentries + (input.sponsoring ?? 0) - (input.sponsored ?? 0);
  const locked =
    BigInt(Math.max(entries, 0)) * BASE_RESERVE +
    (input.sellingLiabilities ?? 0n) +
    FEE_HEADROOM;
  const free = input.balance - locked;
  return free > 0n ? free : 0n;
}

/** US dollars per lumen, E7, from what was paid and what came back. */
export function xlmPriceE7(
  side: SwapSide,
  sendUnits: bigint,
  receiveUnits: bigint,
): bigint | null {
  const [usdc, xlm] =
    side === "buy" ? [sendUnits, receiveUnits] : [receiveUnits, sendUnits];
  if (usdc <= 0n || xlm <= 0n) return null;
  return (usdc * E7) / xlm;
}

/** Which asset a side spends and which it receives. */
export function legs(side: SwapSide, usdc: string) {
  return side === "buy"
    ? { send: usdc, receive: "native" }
    : { send: "native", receive: usdc };
}

export type SignedTrade = {
  source: string;
  destination: string;
  send: string;
  receive: string;
  sendUnits: bigint;
  minUnits: bigint;
  trustlines: string[];
};

/**
 * Whether a signed trade is one this page would have built: the owner's
 * wallet trading with itself, USDC for lumens or back, with a floor, and no
 * trustline but the one for what it receives. Returns the side, or the
 * reason it is refused. The transaction need not be the exact one we
 * prepared (the wallet signs what it signs), so its shape is what is held.
 */
export function readSignedTrade(
  trade: SignedTrade,
  owner: { address: string; usdc: string },
): { ok: true; side: SwapSide } | { ok: false; reason: string } {
  if (trade.source !== owner.address || trade.destination !== owner.address)
    return {
      ok: false,
      reason: "A swap here trades your own wallet with itself. Start again.",
    };
  const side: SwapSide | null =
    trade.send === owner.usdc && trade.receive === "native"
      ? "buy"
      : trade.send === "native" && trade.receive === owner.usdc
        ? "sell"
        : null;
  if (!side)
    return {
      ok: false,
      reason: "That is not a trade between USDC and XLM. Start again.",
    };
  if (trade.sendUnits <= 0n)
    return { ok: false, reason: "That trade spends nothing." };
  if (trade.minUnits <= 0n)
    return {
      ok: false,
      reason:
        "That trade has no floor, so it could fill at any price. Start again.",
    };
  if (trade.trustlines.some((t) => t !== trade.receive))
    return {
      ok: false,
      reason: "That trade adds a trustline it does not need. Start again.",
    };
  return { ok: true, side };
}
