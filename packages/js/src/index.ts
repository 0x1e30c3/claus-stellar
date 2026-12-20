// The Claus API from a server of your own. No dependencies: `fetch` and
// Web Crypto are both standard in Node 18+, Bun, Deno and the edge
// runtimes, so this works wherever your code already runs.
//
// Two things it deliberately does not do. It never runs in a browser with
// a real key — `claus_sk_…` is a secret, and a secret in a page is a
// published secret — and it never tells you an event is genuine without
// checking the signature over the *raw* body.

export const API_VERSION = "2026-12-18";

export type RequestOptions = {
  /** Cancel the request (and any pending retry) via AbortController. */
  signal?: AbortSignal;
  /** Per-attempt timeout in milliseconds. Overrides `ClausOptions.timeoutMs`. */
  timeoutMs?: number;
};

export type WriteOptions = RequestOptions & { idempotencyKey?: string };

export type Checkout = {
  id: string;
  object: "checkout";
  status: "open" | "partially_paid" | "paid" | "void";
  currency: string;
  /** A decimal string, as written: "25.00". */
  amount: string;
  /** Integer minor units, as a string so nothing is lost to a float. */
  amount_minor: string;
  paid_minor: string;
  reference: string | null;
  description: string | null;
  /** Where to send the buyer. */
  url: string;
  /** The same page, framed in yours. */
  embed_url: string;
  created_at: string;
  paid_reported_at: string | null;
  /**
   * How it can be paid. The hosted page at `url` already offers every rail
   * listed, so nothing about the redirect changes.
   */
  rails: Array<"stellar">;
  /** Set when the merchant takes USDC on Stellar through claus_router. */
  stellar: { network: StellarNetwork; contract_id: string } | null;
  /** Each captured payment, newest first. `tx_hash` is set for Stellar. */
  payments: Array<{
    rail: "stellar" | "escrow";
    reference: string;
    amount_minor: string;
    tx_hash: string | null;
  }>;
};

export type StellarNetwork = "testnet" | "mainnet";

/**
 * A Stellar transaction on stellar.expert, e.g. for `payments[i].tx_hash`.
 * No Stellar SDK needed: this library stays dependency-free.
 */
export function stellarExplorerUrl(
  hash: string,
  network: StellarNetwork = "testnet",
): string {
  if (!/^[0-9a-f]{64}$/i.test(hash))
    throw new TypeError("A Stellar transaction hash is 64 hex characters.");
  const net = network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${hash.toLowerCase()}`;
}

export type CreateCheckout = {
  /** Up to two decimals: "25.00". */
  amount: string;
  currency?: string;
  /** Your own order id. Comes back on the webhook, so use it to dedupe. */
  reference?: string;
  description?: string;
  customer_name?: string;
  customer_email?: string;
  /** YYYY-MM-DD. */
  due_date?: string;
};

export type List<T> = {
  object: "list";
  data: T[];
  /** More match than were returned: ask again with a higher `limit`. */
  has_more: boolean;
};

export type Status = "open" | "partially_paid" | "paid" | "void";

export type Invoice = {
  id: string;
  object: "invoice";
  number: string;
  status: Status;
  client_name: string;
  currency: string;
  amount: string;
  amount_minor: string;
  paid_minor: string;
  due_date: string;
  recurrence: "none" | "weekly" | "monthly";
  notes: string;
  items: { description: string; quantity: number; unit_price: string }[];
  /** The public page your client pays on. */
  url: string;
  created_at: string;
  paid_reported_at: string | null;
};

export type CreateInvoice = {
  /** Your invoice number; one is made up when you leave it out. */
  number?: string;
  client_name: string;
  client_email?: string;
  /** YYYY-MM-DD. */
  due_date: string;
  notes?: string;
  currency?: string;
  recurrence?: "none" | "weekly" | "monthly";
  /** `unit_price` is a decimal string: "120.00". */
  items: { description: string; quantity: number; unit_price: string }[];
};

export type PaymentLink = {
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

export type CreatePaymentLink = {
  /** Lowercase letters, numbers and single hyphens; part of the URL. */
  slug: string;
  title: string;
  description?: string;
  /** Leave out to let the payer choose. */
  amount?: string;
};

export type UpdatePaymentLink = {
  title?: string;
  description?: string | null;
  amount?: string | null;
  active?: boolean;
};

export type LedgerSummary = {
  object: "ledger_summary";
  currency: "USD";
  accounts: {
    account: string;
    kind: string;
    owner: string | null;
    label: string;
    balance_minor: string;
    currency: string;
  }[];
};

export type LedgerEntry = {
  id: string;
  txn_id: string;
  kind: string;
  ref: string | null;
  memo: string | null;
  account: string;
  debit_minor: string;
  credit_minor: string;
  currency: string;
  created_at: string;
};

export type LedgerEntryList = List<LedgerEntry> & { limit: number; offset: number };
export type LedgerEntryOptions = { limit?: number; offset?: number };

export type Balances = {
  object: "balances";
  currency: "USD";
  stellar: { network: StellarNetwork; address: string } | null;
  balances: {
    /** `merchant_payable`, `tax_reserve` or `pos:<name>`. */
    target: string;
    label: string;
    books_minor: string;
    chain_minor: string | null;
    lock: {
      until: string | null;
      goal_minor: string | null;
      open: boolean;
    } | null;
  }[];
};

type Totals = {
  taken_minor: string;
  deposited_minor: string;
  transfers_minor: string;
  fees_minor: string;
  refunded_minor: string;
  set_aside_minor: string;
  yours_minor: string;
  paid_out_minor: string;
  simulated_out_minor: string;
  platform_minor: string;
};

export type SettlementReport = {
  object: "settlement_report";
  currency: "USD";
  from: string;
  to: string;
  days: (Totals & { day: string })[];
  totals: Totals;
  reconciliation: {
    cash_movement_minor: string;
    expected_minor: string;
    difference_minor: string;
    balanced: boolean;
  };
};

/** A target is `merchant_payable`, `tax_reserve` or `pos:<name>`. */
export type PrepareTransaction =
  | { action: "deposit"; target: string; amount: string; from: string }
  | { action: "send"; target: string; amount: string; to: string }
  | { action: "withdraw"; target: string; amount: string; to?: string };

export type UnsignedTransaction = {
  object: "stellar_transaction";
  action: PrepareTransaction["action"];
  status: "unsigned";
  network: StellarNetwork;
  network_passphrase: string;
  /** The wallet that must sign a deposit; null means the owner's own rail address. */
  signer: string | null;
  xdr: string;
};

export type SubmitTransaction =
  | { action: "deposit" | "withdraw"; signed_xdr: string }
  | { action: "send"; signed_xdr: string; to: string };

export type ConfirmedTransaction = {
  object: "stellar_transaction";
  action: PrepareTransaction["action"];
  status: "confirmed";
  hash: string;
  url: string;
};

export type ListOptions = { limit?: number; offset?: number };

export type WebhookEvent =
  | {
      id: string;
      type: "checkout.paid" | "invoice.paid";
      created: number;
      data: Checkout;
    }
  | {
      id: string;
      type: "test";
      created: number;
      data: { message: string };
    };

/** An error Claus itself reported, with the code it used. */
export class ClausError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { requestId?: string; details?: unknown } = {},
  ) {
    super(message);
    this.name = "ClausError";
    this.status = status;
    this.code = code;
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

/** The signature did not check out. Treat the request as hostile. */
export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureError";
  }
}

export type ClausOptions = {
  /** Your secret key: `claus_sk_…`. Server side only. */
  apiKey: string;
  /** Where Claus is hosted, e.g. "https://pay.example.com". */
  baseUrl: string;
  /** Defaults to the global `fetch`; pass your own to log or retry. */
  fetch?: typeof fetch;
  /**
   * A secret key in a web page is a key anyone can read, so the constructor
   * refuses to run in a browser. Set this only if the page itself is private
   * (an internal tool behind a login) and you accept that.
   */
  dangerouslyAllowBrowser?: boolean;
  /** Default per-attempt timeout in milliseconds. No timeout when omitted. */
  timeoutMs?: number;
  /**
   * Automatic retries on transient failures (429, 5xx, network errors) for
   * safe requests (`GET`, or write requests with an `idempotencyKey`).
   * Defaults to `0` (no automatic retries).
   */
  maxRetries?: number;
};

/** Plain http is allowed only to this machine: a key must not cross a network in the clear. */
function checkedBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(
      `"${raw}" is not a URL; use e.g. "https://pay.example.com".`,
    );
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new Error(
      "baseUrl must be https:// (plain http is allowed only for localhost), so your key is never sent in the clear.",
    );
  if (url.username || url.password)
    throw new Error("Put the key in apiKey, not in the URL.");
  return url.origin + url.pathname.replace(/\/$/, "");
}

export class Claus {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs?: number;
  readonly #maxRetries: number;

  constructor(options: ClausOptions) {
    if (!options.apiKey) throw new Error("A Claus API key is required.");
    if (!options.baseUrl) throw new Error("A Claus baseUrl is required.");
    if (!/^claus_sk_/.test(options.apiKey))
      throw new Error("That is not a Claus secret key (claus_sk_…).");
    if (
      typeof (globalThis as { document?: unknown }).document !== "undefined" &&
      !options.dangerouslyAllowBrowser
    )
      throw new Error(
        "Claus secret keys belong on a server. Call the API from your backend, or see dangerouslyAllowBrowser.",
      );
    this.#apiKey = options.apiKey;
    this.#baseUrl = checkedBaseUrl(options.baseUrl);
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#timeoutMs = options.timeoutMs;
    this.#maxRetries = Math.max(0, options.maxRetries ?? 0);
  }

  /** Opens a checkout. Send the buyer to its `url`. */
  async createCheckout(
    input: CreateCheckout,
    options?: WriteOptions,
  ): Promise<Checkout> {
    return this.#call<Checkout>("POST", "/api/v1/checkouts", input, options);
  }

  /** Reads one back — the authority on whether it is paid. */
  async getCheckout(id: string, options?: RequestOptions): Promise<Checkout> {
    return this.#call<Checkout>(
      "GET",
      `/api/v1/checkouts/${seg(id)}`,
      undefined,
      options,
    );
  }

  /** Newest first. Filter by `status` or by your own `reference`. */
  async listCheckouts(
    options: ListOptions & { status?: Status; reference?: string } & RequestOptions = {},
  ): Promise<List<Checkout>> {
    const { signal, timeoutMs, ...params } = options;
    return this.#call("GET", `/api/v1/checkouts${query(params)}`, undefined, {
      signal,
      timeoutMs,
    });
  }

  /** Closes a checkout nobody has paid. A paid one cannot be voided. */
  async voidCheckout(id: string, options?: WriteOptions): Promise<Checkout> {
    return this.#call(
      "POST",
      `/api/v1/checkouts/${seg(id)}/void`,
      undefined,
      options,
    );
  }

  // ── invoices ─────────────────────────────────────────────────────────────

  async createInvoice(
    input: CreateInvoice,
    options?: WriteOptions,
  ): Promise<Invoice> {
    return this.#call("POST", "/api/v1/invoices", input, options);
  }

  async listInvoices(
    options: ListOptions & { status?: Status } & RequestOptions = {},
  ): Promise<List<Invoice>> {
    const { signal, timeoutMs, ...params } = options;
    return this.#call("GET", `/api/v1/invoices${query(params)}`, undefined, {
      signal,
      timeoutMs,
    });
  }

  async getInvoice(id: string, options?: RequestOptions): Promise<Invoice> {
    return this.#call(
      "GET",
      `/api/v1/invoices/${seg(id)}`,
      undefined,
      options,
    );
  }

  async voidInvoice(id: string, options?: WriteOptions): Promise<Invoice> {
    return this.#call(
      "POST",
      `/api/v1/invoices/${seg(id)}/void`,
      undefined,
      options,
    );
  }

  // ── payment links ────────────────────────────────────────────────────────

  async createPaymentLink(
    input: CreatePaymentLink,
    options?: WriteOptions,
  ): Promise<PaymentLink> {
    return this.#call("POST", "/api/v1/payment_links", input, options);
  }

  async listPaymentLinks(
    options: ListOptions & { active?: boolean } & RequestOptions = {},
  ): Promise<List<PaymentLink>> {
    const { signal, timeoutMs, ...params } = options;
    return this.#call(
      "GET",
      `/api/v1/payment_links${query(params)}`,
      undefined,
      { signal, timeoutMs },
    );
  }

  async getPaymentLink(
    id: string,
    options?: RequestOptions,
  ): Promise<PaymentLink> {
    return this.#call(
      "GET",
      `/api/v1/payment_links/${seg(id)}`,
      undefined,
      options,
    );
  }

  /** Change the words or the amount, or switch it off (`active: false`). */
  async updatePaymentLink(
    id: string,
    change: UpdatePaymentLink,
    options?: WriteOptions,
  ): Promise<PaymentLink> {
    return this.#call(
      "POST",
      `/api/v1/payment_links/${seg(id)}`,
      change,
      options,
    );
  }

  // ── webhook management ──────────────────────────────────────────────────

  /** Read the webhook endpoint. The signing secret is never returned here. */
  async getWebhook(options?: RequestOptions): Promise<{ url: string | null }> {
    return this.#call("GET", "/api/v1/webhook", undefined, options);
  }

  /** Set or replace the endpoint that receives signed events. */
  async setWebhook(
    input: { url: string },
    options?: WriteOptions,
  ): Promise<{ url: string }> {
    return this.#call("PUT", "/api/v1/webhook", input, options);
  }

  /** Rotate the signing secret. Store the returned value server-side. */
  async rotateWebhookSecret(
    options?: WriteOptions,
  ): Promise<{ secret: string }> {
    return this.#call(
      "POST",
      "/api/v1/webhook/rotate",
      undefined,
      options,
    );
  }

  /** Remove the endpoint. */
  async deleteWebhook(options?: WriteOptions): Promise<{ deleted: true }> {
    return this.#call("DELETE", "/api/v1/webhook", undefined, options);
  }

  // ── money ────────────────────────────────────────────────────────────────

  /** Each balance as the books hold it and, once USDC is on, as the contract does. */
  async getBalances(options?: RequestOptions): Promise<Balances> {
    return this.#call("GET", "/api/v1/balances", undefined, options);
  }

  /** The ledger accounts and balances belonging to this API key's owner. */
  async getLedgerSummary(options?: RequestOptions): Promise<LedgerSummary> {
    return this.#call("GET", "/api/v1/ledger/summary", undefined, options);
  }

  /** Every posting of the owner's transactions, newest first. */
  async listLedgerEntries(
    options: LedgerEntryOptions & RequestOptions = {},
  ): Promise<LedgerEntryList> {
    const { signal, timeoutMs, ...params } = options;
    return this.#call(
      "GET",
      `/api/v1/ledger/entries${query(params)}`,
      undefined,
      { signal, timeoutMs },
    );
  }

  /** The settlement report, by day, ending in the reconciliation. Dates are YYYY-MM-DD. */
  async getSettlementReport(
    range: { from: string; to: string } & RequestOptions,
  ): Promise<SettlementReport> {
    const { signal, timeoutMs, ...params } = range;
    return this.#call(
      "GET",
      `/api/v1/reports/settlement${query(params)}`,
      undefined,
      { signal, timeoutMs },
    );
  }

  /**
   * Builds a deposit, send or withdrawal for a wallet to sign. Claus never
   * signs, and neither does this library: sign `xdr` with the wallet named
   * by `signer` (the owner's own rail address when it is null), then pass
   * the result to `submitTransaction`.
   */
  async prepareTransaction(
    input: PrepareTransaction,
    options?: WriteOptions,
  ): Promise<UnsignedTransaction> {
    return this.#call("POST", "/api/v1/stellar/transactions", input, options);
  }

  /** Sends a transaction `prepareTransaction` built, once it is signed. */
  async submitTransaction(
    input: SubmitTransaction,
    options?: WriteOptions,
  ): Promise<ConfirmedTransaction> {
    return this.#call(
      "POST",
      "/api/v1/stellar/transactions/submit",
      input,
      options,
    );
  }

  async #call<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    options?: WriteOptions,
  ): Promise<T> {
    const canRetry = method === "GET" || Boolean(options?.idempotencyKey);
    const maxAttempts = canRetry ? 1 + this.#maxRetries : 1;
    const timeoutMs = options?.timeoutMs ?? this.#timeoutMs;
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.#apiKey}`,
      "Claus-Version": API_VERSION,
      ...(options?.idempotencyKey
        ? { "Idempotency-Key": options.idempotencyKey }
        : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    };
    const encodedBody = body === undefined ? undefined : JSON.stringify(body);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (options?.signal?.aborted) {
        throw options.signal.reason ?? new Error("Request aborted.");
      }
      const { signal, cleanup } = attemptSignal(options?.signal, timeoutMs);
      let response: Response;
      try {
        response = await this.#fetch(`${this.#baseUrl}${path}`, {
          method,
          headers,
          body: encodedBody,
          signal,
        });
      } catch (err) {
        cleanup();
        if (attempt + 1 < maxAttempts && !options?.signal?.aborted) {
          await sleepWithSignal(retryDelayMs(attempt), options?.signal);
          continue;
        }
        throw err;
      }
      cleanup();

      if (
        attempt + 1 < maxAttempts &&
        (response.status === 429 || response.status >= 500)
      ) {
        await sleepWithSignal(
          retryDelayMs(attempt, response.headers.get("retry-after")),
          options?.signal,
        );
        continue;
      }

      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          throw new ClausError(
            response.status,
            "invalid_response",
            `Claus answered ${response.status} with an invalid response.`,
            { requestId: response.headers.get("x-request-id") ?? undefined },
          );
        }
      }
      if (!response.ok) {
        const payload = parsed as {
          error?: {
            code?: string;
            message?: string;
            request_id?: string;
            [k: string]: unknown;
          };
        } | null;
        const error = payload?.error;
        throw new ClausError(
          response.status,
          error?.code ?? "error",
          error?.message ?? `Claus answered ${response.status}`,
          {
            requestId:
              response.headers.get("x-request-id") ??
              error?.request_id ??
              undefined,
            details: error,
          },
        );
      }
      return parsed as T;
    }

    throw new Error("Unreachable retry loop exit.");
  }
}

function attemptSignal(
  outer?: AbortSignal,
  timeoutMs?: number,
): { signal?: AbortSignal; cleanup: () => void } {
  if (!timeoutMs || timeoutMs <= 0) {
    return { signal: outer, cleanup: () => {} };
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason);
    else outer.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(
    () => controller.abort(new Error(`Request timed out after ${timeoutMs}ms.`)),
    timeoutMs,
  );
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

function retryDelayMs(attempt: number, retryAfter?: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(10_000, Math.round(seconds * 1000));
    }
  }
  const base = Math.min(2000, 200 * 2 ** attempt);
  return base + Math.floor(Math.random() * 100);
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new Error("Request aborted."));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Request aborted."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** One path segment, escaped: an id is never pasted into a URL as is. */
const seg = (id: string) => encodeURIComponent(id);

/** `?a=1&b=2` from the options that are set. */
function query(options: Record<string, string | number | boolean | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options))
    if (value !== undefined) params.set(key, String(value));
  const out = params.toString();
  return out ? `?${out}` : "";
}

const encoder = new TextEncoder();

/** Constant time, so a wrong signature tells an attacker nothing. */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return [...new Uint8Array(mac)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export type VerifyOptions = {
  /** How old a delivery may be. Default five minutes. */
  toleranceSeconds?: number;
  /** For tests. Seconds since the epoch. */
  now?: number;
};

/**
 * Whether a delivery really came from your Claus account.
 *
 * `rawBody` has to be the bytes as received — a re-serialised object is a
 * different string and will not verify, which is the usual reason this
 * returns false on a genuine event.
 */
export async function verifyWebhook(
  secret: string,
  rawBody: string,
  header: string | null | undefined,
  options: VerifyOptions = {},
): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key ?? "", rest.join("=")];
    }),
  );
  const timestamp = Number(parts.t);
  const given = parts.v1;
  if (!given || !Number.isFinite(timestamp)) return false;

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now - timestamp) > tolerance) return false;

  return sameString(given, await sign(secret, `${timestamp}.${rawBody}`));
}

/**
 * The event, once the signature is checked. Throws rather than returning
 * null, because the one mistake worth preventing here is acting on an
 * event you forgot to verify.
 */
export async function constructEvent(
  secret: string,
  rawBody: string,
  header: string | null | undefined,
  options: VerifyOptions = {},
): Promise<WebhookEvent> {
  if (!(await verifyWebhook(secret, rawBody, header, options)))
    throw new SignatureError(
      "This delivery is not signed by that secret, or it is too old.",
    );
  return JSON.parse(rawBody) as WebhookEvent;
}
