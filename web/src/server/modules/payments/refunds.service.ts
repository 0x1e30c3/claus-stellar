import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, payments, refunds } from "../../db/client";
import { refundedForInvoice } from "./totals";

// What has been given back. A refund itself happens on chain: the merchant's
// wallet signs `claus_router.refund`, which pays the original payer back out
// of the pots the payment went into, and the Stellar service mirrors the
// `refunded` event into the books (`refund:stellar:<hash>`, one row per
// transaction). This module only reads those rows.

export class RefundRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefundRefusedError";
  }
}

export type RefundView = {
  id: string;
  refundId: string;
  captureId: string;
  invoiceId: string;
  amountMinor: string;
  feeReturnedMinor: string;
  currency: string;
  status: "pending" | "completed" | "failed";
  source: "owner" | "chain";
  reason: string | null;
  createdAt: string;
};

const toView = (row: typeof refunds.$inferSelect): RefundView => ({
  id: row.id,
  refundId: row.refundId,
  captureId: row.captureId,
  invoiceId: row.invoiceId,
  amountMinor: row.amountMinor,
  feeReturnedMinor: row.feeReturnedMinor,
  currency: row.currency,
  status: row.status,
  source: row.source,
  reason: row.reason,
  createdAt: row.createdAt.toISOString(),
});

/** Everything already given back against one capture, as minor units. */
export async function refundedTotal(
  captureId: string,
  exceptRefundId?: string,
): Promise<bigint> {
  const rows = await getDb()
    .select()
    .from(refunds)
    .where(
      and(
        eq(refunds.captureId, captureId),
        inArray(refunds.status, ["completed", "pending"]),
      ),
    );
  return rows
    .filter((row) => row.refundId !== exceptRefundId)
    .reduce((sum, row) => sum + BigInt(row.amountMinor), 0n);
}

export { refundedForInvoice };

/** Everything this owner has given back, newest first. */
export async function listRefunds(owner: string): Promise<RefundView[]> {
  const rows = await getDb()
    .select()
    .from(refunds)
    .where(eq(refunds.owner, owner))
    .orderBy(desc(refunds.createdAt))
    .limit(20);
  return rows.map(toView);
}

/** What was given back against one invoice, for the invoice screens. */
export async function listRefundsForInvoice(
  owner: string,
  invoiceId: string,
): Promise<RefundView[]> {
  const rows = await getDb()
    .select()
    .from(refunds)
    .where(and(eq(refunds.owner, owner), eq(refunds.invoiceId, invoiceId)));
  return rows.map(toView);
}

export type RefundablePayment = {
  paymentId: string;
  captureId: string;
  capturedMinor: string;
  refundedMinor: string;
  refundableMinor: string;
  currency: string;
  capturedAt: string;
};

/**
 * The captured payments behind an invoice and what is still refundable on
 * each. Read from the payments and the refunds, never from the invoice:
 * what was taken and what came back are both facts of their own.
 */
export async function refundablePayments(
  owner: string,
  invoiceId: string,
): Promise<RefundablePayment[]> {
  const rows = await getDb()
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.owner, owner),
        eq(payments.invoiceId, invoiceId),
        eq(payments.status, "captured"),
      ),
    );
  const out: RefundablePayment[] = [];
  for (const row of rows) {
    if (!row.captureId) continue;
    const captured = BigInt(row.capturedMinor ?? "0");
    const returned = await refundedTotal(row.captureId);
    out.push({
      paymentId: row.id,
      captureId: row.captureId,
      capturedMinor: captured.toString(),
      refundedMinor: returned.toString(),
      refundableMinor: (captured > returned
        ? captured - returned
        : 0n
      ).toString(),
      currency: row.currency,
      capturedAt: row.updatedAt.toISOString(),
    });
  }
  return out;
}
