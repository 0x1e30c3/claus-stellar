import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {
  type Currency,
  formatMinor,
  MAX_ORDER_MINOR,
  toDecimal,
  toMinor,
} from "../../../features/invoices/money";
import type { Allocation } from "../../../features/split/evaluate";
import { MAX_QUANTITY } from "../../../features/storefront/config";
import { newId } from "../../../lib/ids";
import { getDb, invoices, payments } from "../../db/client";
import { createInvoice } from "../invoices/invoices.service";
import { account, type Posting, post } from "../ledger/ledger.service";
import { settleCapture } from "../ledger/settlement.service";
import { enqueue } from "../outbox/outbox.service";
import { topics } from "../outbox/topics";
import { resolveLink } from "../paymentLinks/paymentLinks.service";
import { publishedProduct } from "../storefront/storefront.service";
import { applyInvoicePayment } from "./applyPayment";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "./payments.errors";
import { capturedTotal, refundedForInvoice, settledForInvoice } from "./totals";

// A payment arrives on Stellar: the payer's wallet signs `claus_router.pay`
// (or funds a Trustless Work escrow), the chain confirms it, and the posting
// here moves the money in our ledger. Only that last step may change what
// anyone is owed, and it is keyed by the transaction, so the browser's
// submit, the confirm retry and the event watcher may all run it.

export type LinkOrderInput = {
  owner: string;
  slug: string;
  /** Only used when the link lets the payer choose. */
  amount?: string;
};

/**
 * The invoice a payment link writes when someone decides to pay. Shared by
 * every rail, so the checks on the link and the amount exist once.
 */
export async function linkInvoice(input: LinkOrderInput) {
  const link = await resolveLink({ owner: input.owner, slug: input.slug });
  if (!link) throw new PaymentNotFoundError("No such payment link.");

  let amountMinor: bigint;
  try {
    amountMinor = link.amountMinor
      ? BigInt(link.amountMinor)
      : toMinor(input.amount ?? "");
  } catch {
    throw new InvoiceNotPayableError("Enter an amount like 25.00.");
  }
  if (amountMinor <= 0n)
    throw new InvoiceNotPayableError("Enter an amount like 25.00.");
  if (amountMinor > MAX_ORDER_MINOR)
    throw new InvoiceNotPayableError(
      `A single payment cannot come to more than ${formatMinor(MAX_ORDER_MINOR)}.`,
    );

  const invoice = await createInvoice(input.owner, {
    number: `LNK-${newId(8).toUpperCase()}`,
    clientName: "Payment link",
    clientEmail: null,
    dueDate: new Date().toISOString().slice(0, 10),
    notes: link.title,
    items: [
      {
        description: link.title,
        quantity: 1,
        unitPrice: toDecimal(amountMinor),
      },
    ],
    currency: link.currency as Currency,
    recurrence: "none",
    reference: `link:${link.slug}`,
  });
  return invoice;
}

export type StorefrontOrderInput = {
  slug: string;
  productId: string;
  /** Only used when the item lets the payer name the amount. */
  amount?: string;
  /** Only used when the item lets the payer choose how many. */
  quantity?: number;
};

/**
 * The invoice a storefront sale writes, after every check against the
 * stored item. Shared by every rail; the item comes back too, because an
 * escrow item is paid differently.
 */
export async function storefrontInvoice(input: StorefrontOrderInput) {
  const found = await publishedProduct(input.slug, input.productId);
  if (!found) throw new PaymentNotFoundError("No such item for sale.");
  const { storefront, product } = found;

  if (product.soldOut)
    throw new InvoiceNotPayableError("That one is sold out.");

  // How many. The page may ask for a number; what it is allowed to be comes
  // from the stored item, never from the request.
  let count = 1n;
  if (product.quantity) {
    const asked = Math.trunc(Number(input.quantity ?? 1));
    const ceiling = Math.min(product.limit, MAX_QUANTITY);
    if (!Number.isFinite(asked) || asked < 1)
      throw new InvoiceNotPayableError("Choose how many you want.");
    if (asked > ceiling)
      throw new InvoiceNotPayableError(
        `You can order at most ${ceiling} of those at once.`,
      );
    count = BigInt(asked);
  }

  // What each costs. A fixed price is read from the shop; an open one is
  // read from the payer and then held to the bounds the shop set.
  let unitMinor: bigint;
  if (product.priceMinor) {
    unitMinor = BigInt(product.priceMinor);
  } else {
    try {
      unitMinor = toMinor(input.amount ?? "");
    } catch {
      throw new InvoiceNotPayableError("Enter an amount like 25.00.");
    }
    const floor = product.minMinor ? BigInt(product.minMinor) : 1n;
    const ceiling = product.maxMinor
      ? BigInt(product.maxMinor)
      : MAX_ORDER_MINOR;
    if (unitMinor < floor)
      throw new InvoiceNotPayableError(
        `The least for this is ${formatMinor(floor, storefront.currency)}.`,
      );
    if (unitMinor > ceiling)
      throw new InvoiceNotPayableError(
        `The most for this is ${formatMinor(ceiling, storefront.currency)}.`,
      );
  }
  if (unitMinor <= 0n)
    throw new InvoiceNotPayableError("Enter an amount like 25.00.");

  const totalMinor = unitMinor * count;
  if (totalMinor > MAX_ORDER_MINOR)
    throw new InvoiceNotPayableError(
      `A single order cannot come to more than ${formatMinor(MAX_ORDER_MINOR, storefront.currency)}.`,
    );

  const invoice = await createInvoice(storefront.owner, {
    number: `SHOP-${newId(8).toUpperCase()}`,
    clientName: "Storefront",
    clientEmail: null,
    dueDate: new Date().toISOString().slice(0, 10),
    notes: `${product.name} — ${storefront.title}`,
    items: [
      {
        description: product.name,
        quantity: Number(count),
        unitPrice: toDecimal(unitMinor),
      },
    ],
    currency: storefront.currency as Currency,
    recurrence: "none",
    reference: `shop:${storefront.slug}/${product.id}`,
  });
  return { invoice, storefront, product };
}

export async function paymentByOrder(orderId: string) {
  const [row] = await getDb()
    .select()
    .from(payments)
    .where(eq(payments.orderId, orderId))
    .limit(1);
  return row ?? null;
}

/**
 * What a rail hands the one writer: a confirmed payment, read back from the
 * chain, with the split the contract already made so the books mirror it
 * instead of re-deciding it.
 */
export type CaptureInput = {
  provider: "stellar" | "escrow";
  /** `stellar:<tx hash>` or `escrow:<contract id>`: the ledger's idempotency key. */
  captureId: string;
  orderId: string | null;
  paymentId: string | null;
  status: "COMPLETED" | "PENDING";
  grossMinor: bigint;
  /** Network fees are paid by the payer in XLM, so this is 0 on Stellar. */
  feeMinor: bigint;
  currency: string;
  /** The split as it already happened, in cents. */
  allocations?: Allocation[];
};

const cashAccount = (provider: CaptureInput["provider"]) =>
  provider === "escrow" ? account.stellarEscrow() : account.stellarUsdc();

const captureMemo = (capture: CaptureInput) =>
  capture.provider === "escrow"
    ? `Trustless Work escrow ${capture.captureId.replace(/^escrow:/, "")}`
    : `Stellar tx ${capture.captureId.replace(/^stellar:/, "")}`;

/**
 * The money path's only writer. Posts the capture to the ledger, marks the
 * payment captured and reports the invoice paid. Safe to run again with the
 * same capture: the ledger refuses a second posting and the invoice is
 * reported with the sum of its captures rather than a delta.
 */
export async function recordCapture(capture: CaptureInput): Promise<{
  recorded: boolean;
  paidMinor: string;
  invoiceId: string;
  becamePaid: boolean;
}> {
  const row = capture.orderId
    ? await paymentByOrder(capture.orderId)
    : await paymentById(capture.paymentId);
  if (!row)
    throw new PaymentNotFoundError(
      `Capture ${capture.captureId} matches no payment of ours.`,
    );
  if (capture.status !== "COMPLETED" && capture.status !== "PENDING")
    throw new InvoiceNotPayableError(
      `Capture ${capture.captureId} is ${capture.status}.`,
    );

  const net = capture.grossMinor - capture.feeMinor;
  // The payer's USDC lands in the contract (or the escrow); the gross becomes
  // a liability towards the merchant until it is split and withdrawn.
  const { posted } = await post(
    {
      id: `capture:${capture.captureId}`,
      kind: "payment.captured",
      owner: row.owner,
      ref: `invoice:${row.invoiceId}`,
      memo: captureMemo(capture),
      currency: capture.currency,
    },
    (
      [
        { account: cashAccount(capture.provider), debitMinor: net },
        { account: account.pspFee(), debitMinor: capture.feeMinor },
        {
          account: account.inFlight(row.owner),
          creditMinor: capture.grossMinor,
        },
      ] satisfies Posting[]
    ).filter((p) => (p.debitMinor ?? p.creditMinor ?? 0n) > 0n),
  );

  const now = new Date();
  await getDb()
    .update(payments)
    .set({
      captureId: capture.captureId,
      status: "captured",
      capturedMinor: capture.grossMinor.toString(),
      feeMinor: capture.feeMinor.toString(),
      updatedAt: now,
    })
    .where(and(eq(payments.id, row.id), eq(payments.status, "created")));

  // Divide it according to the owner's rules. The fast path keeps the demo
  // instant; if it fails, the queue retries it rather than leaving the money
  // sitting in `in_flight` unnoticed.
  try {
    await settleCapture({
      owner: row.owner,
      captureId: capture.captureId,
      invoiceId: row.invoiceId,
      grossMinor: capture.grossMinor,
      currency: capture.currency,
      allocations: capture.allocations,
    });
  } catch {
    await enqueue(topics.settleCapture, {
      owner: row.owner,
      captureId: capture.captureId,
      invoiceId: row.invoiceId,
      grossMinor: capture.grossMinor.toString(),
      currency: capture.currency,
      allocations: capture.allocations?.map((a) => ({
        name: a.name,
        target: a.target,
        amountMinor: a.amountMinor.toString(),
      })),
    });
  }

  // Net of refunds, not gross. A capture that followed a refund used to
  // report everything ever taken and quietly drop what had been given
  // back, so an invoice that was paid, refunded, then paid again read as
  // overpaid — and a partly refunded one could reach `paid` early.
  const paid = await settledForInvoice(row.invoiceId);
  const applied = await applyInvoicePayment(
    row.owner,
    row.invoiceId,
    paid.toString(),
    { await: true },
  );
  return {
    recorded: posted,
    paidMinor: paid.toString(),
    invoiceId: row.invoiceId,
    becamePaid: applied.becamePaid,
  };
}

async function paymentById(id: string | null) {
  if (!id) return null;
  const [row] = await getDb()
    .select()
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1);
  return row ?? null;
}

export { capturedTotal, refundedForInvoice, settledForInvoice };

export type PaymentActivity = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  clientName: string;
  capturedMinor: string;
  feeMinor: string;
  currency: string;
  capturedAt: string;
};

/** The owner's most recent captured payments, newest first. */
export async function recentPayments(
  owner: string,
  limit = 8,
): Promise<PaymentActivity[]> {
  const rows = await getDb()
    .select({
      id: payments.id,
      invoiceId: payments.invoiceId,
      invoiceNumber: invoices.number,
      clientName: invoices.clientName,
      capturedMinor: payments.capturedMinor,
      feeMinor: payments.feeMinor,
      currency: payments.currency,
      capturedAt: payments.updatedAt,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(and(eq(payments.owner, owner), eq(payments.status, "captured")))
    .orderBy(desc(payments.updatedAt))
    .limit(limit);
  return rows.map((row) => ({
    ...row,
    capturedMinor: row.capturedMinor ?? "0",
    feeMinor: row.feeMinor ?? "0",
    capturedAt: row.capturedAt.toISOString(),
  }));
}
