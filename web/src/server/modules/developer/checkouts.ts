import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { toDecimal } from "../../../features/invoices/money";
import type { InvoiceView } from "../../../features/invoices/types";
import {
  type Db,
  getDb,
  invoices,
  payments,
  stellarAccounts,
} from "../../db/client";
import { createInvoice, publicInvoice } from "../invoices/invoices.service";
import { stellarConfig } from "../stellar/stellar.config";
import type {
  CheckoutInput,
  CheckoutRail,
  CheckoutView,
} from "./developer.schema";

/** What toCheckout needs beyond the invoice; `checkoutFor` reads it. */
export type CheckoutFacts = Pick<
  CheckoutView,
  "rails" | "stellar" | "payments"
>;

const NO_FACTS: CheckoutFacts = {
  rails: [],
  stellar: null,
  payments: [],
};

// A checkout is an invoice created by the merchant's server. It is paid and
// settled exactly like one, and a signed webhook tells the merchant's server
// once it is reported paid.

export function toCheckout(
  invoice: InvoiceView,
  origin: string,
  facts: CheckoutFacts = NO_FACTS,
): CheckoutView {
  const paid = BigInt(invoice.paidMinor);
  return {
    id: invoice.id,
    object: "checkout",
    status:
      invoice.status === "pending"
        ? paid > 0n
          ? "partially_paid"
          : "open"
        : invoice.status,
    currency: invoice.currency,
    amount: toDecimal(BigInt(invoice.totalMinor)),
    amount_minor: invoice.totalMinor,
    paid_minor: invoice.paidMinor,
    reference: invoice.reference,
    description: invoice.notes,
    url: `${origin}/i/${invoice.token}`,
    embed_url: `${origin}/embed/i/${invoice.token}`,
    created_at: invoice.createdAt,
    paid_reported_at: invoice.paidReportedAt,
    rails: facts.rails,
    stellar: facts.stellar,
    payments: facts.payments,
  };
}

/**
 * The checkout as the API and the webhook report it: which rails the
 * merchant takes right now, and every payment that landed, with its Stellar
 * transaction hash where there is one. Reads the rows directly rather than
 * through the Stellar service, which itself depends on the payment path.
 */
export async function checkoutFor(
  invoice: InvoiceView,
  origin: string,
  executor: Db = getDb(),
): Promise<CheckoutView> {
  const db = executor;
  let c: ReturnType<typeof stellarConfig> = null;
  try {
    c = stellarConfig();
  } catch {
    c = null;
  }
  const [activated] = c
    ? await db
        .select({ owner: stellarAccounts.owner })
        .from(stellarAccounts)
        .where(eq(stellarAccounts.owner, invoice.username))
        .limit(1)
    : [];
  const rails: CheckoutRail[] = c && activated ? ["stellar"] : [];
  const rows = await db
    .select()
    .from(payments)
    .where(
      and(eq(payments.invoiceId, invoice.id), eq(payments.status, "captured")),
    )
    .orderBy(desc(payments.updatedAt));
  return toCheckout(invoice, origin, {
    rails,
    stellar:
      c && activated ? { network: c.network, contract_id: c.contractId } : null,
    payments: rows.flatMap((row) =>
      row.captureId
        ? [
            {
              rail: row.provider === "escrow" ? "escrow" : "stellar",
              reference: row.captureId,
              amount_minor: row.capturedMinor ?? row.amountMinor,
              tx_hash:
                row.provider === "stellar"
                  ? row.captureId.replace(/^stellar:/, "")
                  : null,
            },
          ]
        : [],
    ),
  });
}

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export async function createCheckout(
  owner: string,
  input: CheckoutInput,
  executor?: Parameters<typeof createInvoice>[2],
): Promise<InvoiceView> {
  const id = randomBytes(5).toString("hex").toUpperCase();
  return createInvoice(
    owner,
    {
      number: `CO-${id}`,
      clientName: input.customer_name || "Checkout",
      clientEmail: input.customer_email ?? null,
      dueDate: input.due_date ?? inDays(7),
      notes: input.description,
      items: [
        {
          description: input.description || "Checkout",
          quantity: 1,
          unitPrice: input.amount,
        },
      ],
      currency: input.currency,
      recurrence: "none",
      source: "api",
      reference: input.reference ?? null,
    },
    executor,
  );
}

/** A checkout (any invoice) of `owner`, by id. */
export async function getCheckout(
  owner: string,
  id: string,
  db: Db = getDb(),
): Promise<InvoiceView | null> {
  const [row] = await db
    .select({ token: invoices.token, owner: invoices.owner })
    .from(invoices)
    .where(eq(invoices.id, id))
    .limit(1);
  return row?.owner === owner ? publicInvoice(row.token) : null;
}
