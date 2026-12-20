import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { toDecimal } from "../../../features/invoices/money";
import type { InvoiceView } from "../../../features/invoices/types";
import { type Db, getDb } from "../../db/client";
import { readable } from "../../trpc";
import {
  InvoiceClosedError,
  InvoiceLockedError,
  InvoiceNotFoundError,
  InvoiceNumberTakenError,
} from "../invoices/invoices.errors";
import {
  PaymentLinkNotFoundError,
  PaymentLinkSlugUnavailableError,
} from "../paymentLinks/paymentLinks.errors";
import type { LinkOutput } from "../paymentLinks/paymentLinks.schema";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "../payments/payments.errors";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
  StellarOffError,
  TxFailedError,
  TxPendingError,
} from "../stellar/stellar.errors";
import {
  InvalidWebhookUrlError,
  WebhookNotFoundError,
} from "./developer.errors";
import {
  apiError,
  apiJson,
  authorize,
  BodyTooLargeError,
  publicOrigin,
  readBody,
  recordCall,
  requestIdOf,
  withRequestId,
} from "./http";
import {
  IdempotencyMismatch,
  type IdempotencyOptions,
  idempotencyKey,
  idempotent,
} from "./idempotency";

// The merchant REST API's plumbing: one wrapper every /api/v1 route goes
// through, so authentication, JSON parsing, validation and the mapping of a
// domain error to a status code are decided in one place, and the views
// that turn a row into what the API promises. Every route is scoped to the
// API key's owner; an id that belongs to someone else is "not found", not
// "forbidden", so a guessed id learns nothing.

export class ApiNotFound extends Error {}

/** An idempotent route keeps the status it first answered with. */
export class ApiResponse<T> {
  constructor(
    readonly status: number,
    readonly body: T,
  ) {}
}

/** A domain error as the status and code the API documents. */
function asResponse(e: unknown): Response | null {
  if (e instanceof IdempotencyMismatch)
    return apiError(
      422,
      "idempotency_key_reused",
      "Idempotency-Key was already used with a different request.",
    );
  if (e instanceof z.ZodError)
    return apiError(400, "invalid_request", readable(e));
  if (e instanceof SyntaxError)
    return apiError(400, "invalid_json", "The body must be JSON.");
  if (e instanceof BodyTooLargeError)
    return apiError(413, "too_large", "The body is larger than 64 KiB.");
  if (
    e instanceof ApiNotFound ||
    e instanceof InvoiceNotFoundError ||
    e instanceof PaymentLinkNotFoundError ||
    e instanceof PaymentNotFoundError ||
    e instanceof WebhookNotFoundError
  )
    return apiError(404, "not_found", e.message || "Not found.");
  if (e instanceof InvalidWebhookUrlError)
    return apiError(400, "invalid_request", e.message);
  if (
    e instanceof InvoiceNumberTakenError ||
    e instanceof PaymentLinkSlugUnavailableError ||
    e instanceof InvoiceClosedError ||
    e instanceof InvoiceLockedError
  )
    return apiError(409, "conflict", e.message);
  if (e instanceof NotActivatedError || e instanceof StellarOffError)
    return apiError(409, "rail_off", e.message);
  if (
    e instanceof InvoiceNotPayableError ||
    e instanceof PayerNotReadyError ||
    e instanceof ChainMismatchError ||
    e instanceof TxFailedError
  )
    return apiError(422, "refused", e.message);
  if (e instanceof TxPendingError) return apiError(202, "pending", e.message);
  return null;
}

type Context = {
  owner: string;
  keyId: string;
  tx?: Db;
  origin: string;
  url: URL;
  /** The parsed JSON body, or undefined for a request with none. */
  body: unknown;
  /** Adds to what the audit log records about this call (never a secret). */
  note: (detail: Record<string, unknown>) => void;
  idempotent: <T>(
    payload: unknown,
    work: (tx: Db) => Promise<T>,
    options?: IdempotencyOptions<T>,
  ) => Promise<ApiResponse<T>>;
};

/**
 * Runs one API route: authenticates the key, reads the body if there is
 * one, and turns what `work` throws into the documented error. What it
 * returns is sent as JSON with `status`.
 */
export async function api(
  request: Request,
  work: (ctx: Context) => Promise<unknown>,
  status = 200,
): Promise<Response> {
  const rid = requestIdOf(request);
  const auth = await authorize(request);
  if (auth instanceof Response) return withRequestId(auth, rid);
  const detail: Record<string, unknown> = { request_id: rid };
  let response: Response;
  try {
    const idempotencyPath = new URL(request.url).pathname;
    const supportsIdempotency = ["POST", "PUT", "DELETE"].includes(
      request.method,
    );
    const rawKey = supportsIdempotency ? idempotencyKey(request) : null;
    if (rawKey instanceof Response) return withRequestId(rawKey, rid);
    const result = await work({
      owner: auth.owner,
      keyId: auth.keyId,
      origin: publicOrigin(request),
      url: new URL(request.url),
      body: await readBody(request),
      note: (d) => Object.assign(detail, d),
      idempotent: async (payload, operation, options) => {
        if (!rawKey) return new ApiResponse(status, await operation(getDb()));
        const saved = await idempotent(
          auth,
          rawKey,
          request.method,
          idempotencyPath,
          payload,
          async (tx) => ({ status, body: await operation(tx) }),
          options,
        );
        return new ApiResponse(saved.status, saved.body);
      },
    });

    response =
      result instanceof ApiResponse
        ? apiJson(result.body, result.status)
        : apiJson(result, status);
  } catch (e) {
    const known = asResponse(e);
    if (!known) {
      // The cause goes to the server's log, never to the caller.
      console.error("[api/v1]", e);
    }
    response =
      known ?? apiError(500, "internal", "Something went wrong on our side.");
  }
  // Refusals are recorded too: a key being used to try things is worth seeing.
  await recordCall(auth, request, response.status, detail);
  return withRequestId(response, rid);
}

/** `?limit=` as a number between 1 and 100, 20 when absent. */
export function limitOf(url: URL): number {
  const raw = Number(url.searchParams.get("limit") ?? 20);
  return Number.isInteger(raw) ? Math.min(Math.max(raw, 1), 100) : 20;
}

/** `?offset=` as a non-negative integer, 0 when absent or nonsense. */
export function offsetOf(url: URL): number {
  const raw = Number(url.searchParams.get("offset") ?? 0);
  return Number.isInteger(raw) && raw >= 0 ? raw : 0;
}

export const ID = /^[0-9A-Za-z]{8,24}$/;

export function idOf(id: string): string {
  if (!ID.test(id)) throw new ApiNotFound("No such object.");
  return id;
}

export const list = <T>(data: T[], hasMore: boolean) => ({
  object: "list" as const,
  data,
  has_more: hasMore,
});

// ── invoices ───────────────────────────────────────────────────────────────

export type InvoiceApi = {
  id: string;
  object: "invoice";
  number: string;
  status: "open" | "partially_paid" | "paid" | "void";
  client_name: string;
  currency: string;
  amount: string;
  amount_minor: string;
  paid_minor: string;
  due_date: string;
  recurrence: "none" | "weekly" | "monthly";
  notes: string;
  items: { description: string; quantity: number; unit_price: string }[];
  url: string;
  created_at: string;
  paid_reported_at: string | null;
};

export function invoiceApi(v: InvoiceView, origin: string): InvoiceApi {
  const paid = BigInt(v.paidMinor);
  return {
    id: v.id,
    object: "invoice",
    number: v.number,
    status:
      v.status === "pending"
        ? paid > 0n
          ? "partially_paid"
          : "open"
        : v.status,
    client_name: v.clientName,
    currency: v.currency,
    amount: toDecimal(BigInt(v.totalMinor)),
    amount_minor: v.totalMinor,
    paid_minor: v.paidMinor,
    due_date: v.dueDate,
    recurrence: v.recurrence,
    notes: v.notes,
    items: v.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unitPrice,
    })),
    url: `${origin}/i/${v.token}`,
    created_at: v.createdAt,
    paid_reported_at: v.paidReportedAt,
  };
}

/** The API's snake_case invoice, turned into the form's own input. */
export const invoiceCreate = z
  .object({
    number: z.string().optional(),
    client_name: z.string(),
    client_email: z.string().optional(),
    due_date: z.string(),
    notes: z.string().optional(),
    currency: z.string().optional(),
    recurrence: z.enum(["none", "weekly", "monthly"]).optional(),
    items: z
      .array(
        z
          .object({
            description: z.string(),
            quantity: z.number(),
            unit_price: z.string(),
          })
          .strict(),
      )
      .min(1)
      .max(25),
  })
  .strict()
  .transform((v) => ({
    number: v.number ?? `INV-${randomBytes(4).toString("hex").toUpperCase()}`,
    clientName: v.client_name,
    clientEmail: v.client_email ?? "",
    dueDate: v.due_date,
    notes: v.notes ?? "",
    currency: v.currency,
    recurrence: v.recurrence,
    items: v.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unit_price,
    })),
  }));

// ── payment links ──────────────────────────────────────────────────────────

export type PaymentLinkApi = {
  id: string;
  object: "payment_link";
  slug: string;
  title: string;
  description: string | null;
  /** Null when the payer chooses the amount. */
  amount: string | null;
  amount_minor: string | null;
  currency: string;
  active: boolean;
  url: string;
  created_at: string;
};

export function linkApi(l: LinkOutput, origin: string): PaymentLinkApi {
  return {
    id: l.id,
    object: "payment_link",
    slug: l.slug,
    title: l.title,
    description: l.description,
    amount: l.amountMinor ? toDecimal(BigInt(l.amountMinor)) : null,
    amount_minor: l.amountMinor,
    currency: l.currency,
    active: l.state === "active",
    url: `${origin}/pay/${l.owner}/${l.slug}`,
    created_at: l.createdAt,
  };
}

// ── balances ───────────────────────────────────────────────────────────────

export type BalancesApi = {
  object: "balances";
  currency: "USD";
  /** Null until the owner turns USDC on; balances are then the books' only. */
  stellar: { network: "testnet" | "mainnet"; address: string } | null;
  balances: {
    target: string;
    label: string;
    /** What the books say. */
    books_minor: string;
    /** What the contract holds, when the rail is on. */
    chain_minor: string | null;
    lock: {
      until: string | null;
      goal_minor: string | null;
      open: boolean;
    } | null;
  }[];
};
