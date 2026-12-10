import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { DEFAULT_CURRENCY } from "../../../features/invoices/money";
import { newId } from "../../../lib/ids";
import { getDb, isUniqueViolation, payouts } from "../../db/client";
import { account } from "../ledger/accounts";
import { balance } from "../ledger/ledger.service";

// Releasing what is owed to a merchant. On Stellar the money sits in
// claus_router, and only the merchant's own wallet can take it out — the
// server signs nothing. So a release is two acts:
//
// 1. Here: the release is decided (by the owner, or by the Guardian for an
//    agent's proposal) and recorded as a `pending` payout to a Stellar
//    address. Nothing is posted: no money has moved.
// 2. In the dashboard: the owner signs `withdraw(Payable → destination)`.
//    The `withdrawn` event is read back from the chain, posted as
//    `withdraw:stellar:<hash>`, and this row becomes `paid` with its hash.
//
// A release cannot be made twice: the row is keyed by a hash of the whole
// intent, and the ledger posting by the transaction that carried it out.

export class PayoutRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayoutRefusedError";
  }
}

export const STELLAR_ADDRESS = /^G[A-Z2-7]{55}$/;

/** Released but not yet signed: already spoken for, though still in the pot. */
export async function pendingMinor(owner: string): Promise<bigint> {
  const [row] = await getDb()
    .select({ total: sql<string>`coalesce(sum(${payouts.amountMinor}), 0)` })
    .from(payouts)
    .where(and(eq(payouts.owner, owner), eq(payouts.status, "pending")));
  return BigInt(row?.total ?? "0");
}

/** What is available to release right now: owed, less what already waits for a signature. */
export async function payableMinor(owner: string): Promise<bigint> {
  const [owed, pending] = await Promise.all([
    balance(account.merchantPayable(owner)),
    pendingMinor(owner),
  ]);
  return owed - pending;
}

/**
 * The release's identity, derived from the whole intent rather than
 * generated: the same intent can only ever be recorded once.
 *
 * `intentKey` is what makes one attempt — a nonce the release form holds
 * while it is open, or the id of an approved Guardian proposal. It is part
 * of the hash, so a retry of one attempt dedupes while a deliberate second
 * release does not.
 */
function payoutKey(intent: {
  owner: string;
  amountMinor: bigint;
  currency: string;
  destination: string;
  intentKey: string;
}): string {
  const canonical = [
    intent.owner,
    intent.amountMinor.toString(),
    intent.currency,
    intent.destination,
    intent.intentKey,
  ].join("|");
  return `po_${createHash("sha256").update(canonical).digest("hex").slice(0, 24)}`;
}

export type PayoutView = {
  id: string;
  senderBatchId: string;
  destination: string;
  amountMinor: string;
  currency: string;
  status: "pending" | "paid" | "failed" | "simulated";
  rail: "stellar" | "gaian" | null;
  txHash: string | null;
  error: string | null;
  createdAt: string;
};

export const toPayoutView = (row: typeof payouts.$inferSelect): PayoutView => ({
  id: row.id,
  senderBatchId: row.senderBatchId,
  destination: row.destination,
  amountMinor: row.amountMinor,
  currency: row.currency,
  status: row.status,
  rail: row.rail,
  txHash: row.txHash,
  error: row.error,
  createdAt: row.createdAt.toISOString(),
});

/**
 * Decides a release to a Stellar address. The money moves when the owner
 * signs the withdrawal it waits for; until then it is `pending`.
 */
export async function releasePayout(
  owner: string,
  input: { amountMinor: bigint; destination: string; intentKey: string },
): Promise<PayoutView> {
  if (input.amountMinor <= 0n)
    throw new PayoutRefusedError("Release an amount above zero.");
  if (!STELLAR_ADDRESS.test(input.destination))
    throw new PayoutRefusedError(
      "Release to a Stellar address (it starts with G and is 56 characters).",
    );

  const currency = DEFAULT_CURRENCY;
  const key = payoutKey({ owner, currency, ...input });
  // The same intent twice is a retry: hand back the first one.
  const existing = await byKey(key);
  if (existing) return existing;

  const available = await payableMinor(owner);
  if (input.amountMinor > available)
    throw new PayoutRefusedError(
      "That is more than is owed to you right now, counting releases still waiting for your signature.",
    );

  try {
    const [row] = await getDb()
      .insert(payouts)
      .values({
        id: newId(),
        owner,
        senderBatchId: key,
        destination: input.destination,
        amountMinor: input.amountMinor.toString(),
        currency,
        status: "pending",
        rail: "stellar",
      })
      .returning();
    return toPayoutView(row);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await byKey(key);
    if (raced) return raced;
    throw error;
  }
}

async function byKey(key: string): Promise<PayoutView | null> {
  const [row] = await getDb()
    .select()
    .from(payouts)
    .where(eq(payouts.senderBatchId, key))
    .limit(1);
  return row ? toPayoutView(row) : null;
}

export async function listPayouts(owner: string): Promise<PayoutView[]> {
  const rows = await getDb()
    .select()
    .from(payouts)
    .where(eq(payouts.owner, owner))
    .orderBy(desc(payouts.createdAt))
    .limit(20);
  return rows.map(toPayoutView);
}
