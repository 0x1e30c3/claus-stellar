// The check between Gaian's unsigned transaction and the owner's wallet.
//
// Gaian builds the transaction; Claus does not. So before the wallet is asked
// to sign it, and again on what comes back signed, it is read and held to the
// order Gaian described: one payment, from the owner, of exactly the quoted
// USDC, to the deposit address, carrying the order's memo, unable to land
// after the order expires. Anything else is refused with a sentence — a
// second operation, another destination, another asset, a different amount,
// a missing memo, no time bound. This is the whole guard; it is pure so that
// every way of getting it wrong is a test.

/** A Stellar transaction, read back into plain data (the SDK does that in rpc.ts). */
export type ReadPayment = {
  source: string;
  memo: { type: "text"; value: string } | { type: "none" } | { type: "other" };
  /** Unix seconds; null when the transaction has no upper time bound. */
  maxTime: number | null;
  /** Set when an operation names a source other than the transaction's. */
  foreignOpSource: boolean;
  ops: ReadOp[];
};

export type ReadOp =
  | { type: "payment"; destination: string; asset: string; units: bigint }
  | {
      type: "pathPaymentStrictReceive";
      destination: string;
      sendAsset: string;
      sendMaxUnits: bigint;
      destAsset: string;
      destUnits: bigint;
    }
  | { type: "other"; name: string };

export type ExpectedOrder = {
  /** The owner's activated wallet, which must be the one paying. */
  owner: string;
  depositAddress: string;
  memo: string;
  /** Our USDC, CODE:ISSUER, which Gaian's tokenAddress must also be. */
  usdc: string;
  /** settlementAmount in base units (7 decimals). */
  units: bigint;
  /** Unix seconds: the order's expiresAt. */
  expiresAt: number;
  /** Paid in USDC, or in XLM through a path payment with this ceiling. */
  pay: { asset: "USDC" } | { asset: "XLM"; sendMaxUnits: bigint };
};

export type Check = { ok: true } | { ok: false; reason: string };

const no = (reason: string): Check => ({ ok: false, reason });

export function checkGaianPayment(
  tx: ReadPayment,
  want: ExpectedOrder,
  nowSeconds: number,
): Check {
  if (tx.source !== want.owner)
    return no("That payment is not from your wallet. Start again.");
  if (tx.foreignOpSource)
    return no("That transaction acts for another account. Nothing was sent.");
  if (tx.ops.length !== 1)
    return no(
      "That transaction does more than pay this order. Nothing was sent.",
    );
  if (tx.memo.type !== "text" || tx.memo.value !== want.memo)
    return no(
      "That payment does not carry this order's memo, so Gaian could not match it. Nothing was sent.",
    );
  if (tx.maxTime === null || tx.maxTime === 0)
    return no(
      "That payment has no time limit, so it could land after the order closed. Nothing was sent.",
    );
  if (tx.maxTime > want.expiresAt)
    return no(
      "That payment could land after the order expires. Nothing was sent.",
    );
  if (tx.maxTime <= nowSeconds)
    return no("This order has expired. Ask for a new quote.");

  const op = tx.ops[0];
  if (want.pay.asset === "USDC") {
    if (op.type !== "payment")
      return no("That is not a plain USDC payment. Nothing was sent.");
    if (op.destination !== want.depositAddress)
      return no(
        "That payment goes somewhere other than Gaian's deposit address. Nothing was sent.",
      );
    if (op.asset !== want.usdc)
      return no("That payment is not in USDC. Nothing was sent.");
    if (op.units !== want.units)
      return no(
        "That payment is not the amount you were quoted. Nothing was sent.",
      );
    return { ok: true };
  }

  if (op.type !== "pathPaymentStrictReceive")
    return no("That is not a payment in XLM for this order. Nothing was sent.");
  if (op.destination !== want.depositAddress)
    return no(
      "That payment goes somewhere other than Gaian's deposit address. Nothing was sent.",
    );
  if (op.sendAsset !== "native")
    return no("That payment does not spend XLM. Nothing was sent.");
  if (op.destAsset !== want.usdc || op.destUnits !== want.units)
    return no(
      "That payment does not deliver the USDC you were quoted. Nothing was sent.",
    );
  if (op.sendMaxUnits <= 0n || op.sendMaxUnits > want.pay.sendMaxUnits)
    return no(
      "That payment could spend more XLM than you were shown. Nothing was sent.",
    );
  return { ok: true };
}

/**
 * The order's amount in base units. Gaian sends it twice, as a decimal
 * (`settlementAmount`) and as base units; the two must agree at Stellar's
 * seven places, or the order is not one we can hold a transaction to.
 */
export function settlementUnits(
  amount: string,
  baseUnits: string,
): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m || !/^\d+$/.test(baseUnits.trim())) return null;
  const fromDecimal =
    BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
  const base = BigInt(baseUnits.trim());
  if (base !== fromDecimal || base <= 0n) return null;
  return base;
}
