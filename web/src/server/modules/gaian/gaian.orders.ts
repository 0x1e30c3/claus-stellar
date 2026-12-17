import "server-only";
import { and, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { getServerEnv } from "../../../env.server";
import { checkGaianPayment } from "../../../features/gaian/checkOrder";
import { countryName } from "../../../features/gaian/countries";
import {
  type OrderAnswer,
  type QuoteAnswer,
  readOrder,
  readQuote,
  STELLAR_CHAIN_ID,
  unitsText,
} from "../../../features/gaian/order";
import { orderStatus } from "../../../features/gaian/status";
import { txUrl } from "../../../features/stellar/explorer";
import { newId } from "../../../lib/ids";
import {
  auditLog,
  gaianOrders,
  gaianQuotes,
  gaianUsers,
  getDb,
} from "../../db/client";
import { notifyCashOut } from "../notifications/notifications.service";
import { config, readPayment, submit, walletHoldings } from "../stellar/rpc";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
} from "../stellar/stellar.errors";
import { activation } from "../stellar/stellar.service";
import { gaian, gaianConfig } from "./gaian.client";
import { GaianError, GaianOffError } from "./gaian.errors";
import { ensureGaianUser, readMarkets } from "./gaian.service";

// Pay a local QR code with USDC, through Gaian (docs/GAIAN.md §4).
//
// Read the QR → quote → place the order → the owner's wallet signs Gaian's
// transaction → submit → verify → follow it to the end. Claus signs nothing
// and builds nothing: Gaian builds the transaction, and Claus holds it to the
// quote the owner was shown (checkOrder.ts) before the wallet sees it and
// again on what comes back signed.
//
// Nothing here is posted to the ledger. The USDC left the books when it was
// withdrawn to the wallet; from there it is the owner's wallet paying a third
// party, as a swap is. The record is gaian_orders and the audit log.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ownerWallet(owner: string) {
  if (!gaianConfig()) throw new GaianOffError();
  const row = await activation(owner);
  if (!row) throw new NotActivatedError();
  const c = config();
  return { address: row.address, usdc: `USDC:${c.usdcIssuer}`, c };
}

async function userId(owner: string): Promise<string> {
  return ensureGaianUser(owner);
}

async function audit(
  owner: string,
  action: string,
  detail: Record<string, unknown>,
) {
  await getDb()
    .insert(auditLog)
    .values({ id: newId(), owner, action, actor: "owner", detail });
}

// ── 1. Read the QR ────────────────────────────────────────────────────────

export type QrReading = {
  country: string;
  countryName: string;
  beneficiaryName: string | null;
  bankName: string | null;
  /** The amount the QR itself carries, in its own currency, if any. */
  amount: string | null;
  currency: string | null;
  /** Whether Gaian has approved this owner for that country yet. */
  ready: boolean;
  words: string;
};

type ParseAnswer = {
  isValid?: boolean;
  country?: string;
  beneficiaryName?: string;
  bankName?: string;
  amount?: number | null;
  currency?: string;
};

const QR_MAX = 1024;

function qrText(qr: string): string {
  const text = qr.trim();
  if (text.length < 10 || text.length > QR_MAX)
    throw new GaianError(
      "That does not look like a payment QR. Paste the text the QR holds.",
      "QR_INVALID",
      400,
    );
  return text;
}

async function marketFor(owner: string, gaianUserId: string, country: string) {
  const markets = readMarkets(
    await gaian(
      "GET",
      `/api/v2/users/${encodeURIComponent(gaianUserId)}/markets`,
    ),
  );
  const now = new Date();
  await getDb()
    .update(gaianUsers)
    .set({ markets, checkedAt: now, updatedAt: now })
    .where(eq(gaianUsers.owner, owner));
  return markets[country];
}

function readiness(
  country: string,
  market: { status: string; action?: string } | undefined,
): { ready: boolean; words: string } {
  const name = countryName(country);
  if (market?.status === "APPROVED") return { ready: true, words: "" };
  if (!market)
    return {
      ready: false,
      words: `Gaian has not listed ${name} for your account.`,
    };
  if (market.status === "PENDING")
    return {
      ready: false,
      words: `Gaian is still checking your documents for ${name}.`,
    };
  if (market.status === "REJECTED")
    return {
      ready: false,
      words: `Gaian refused your verification for ${name}. Settings says why.`,
    };
  if (market.action === "contact_support")
    return {
      ready: false,
      words: `Gaian has not opened ${name} for you. Contact Gaian support.`,
    };
  return {
    ready: false,
    words: `Verify with Gaian for ${name} first, in Settings → Cash out through Gaian.`,
  };
}

/** Who a QR pays, before any money is mentioned. */
export async function readQr(owner: string, qr: string): Promise<QrReading> {
  if (!gaianConfig()) throw new GaianOffError();
  const qrString = qrText(qr);
  const id = await userId(owner);
  const p = await gaian<ParseAnswer>("POST", "/api/v2/parseQr", {
    body: { qrString, userId: id },
  });
  if (!p?.isValid || !p.country || !/^[A-Z]{2}$/.test(p.country))
    throw new GaianError(
      "Gaian could not read that QR. Scan it again, or paste all of its text.",
      "QR_INVALID",
      400,
    );
  const market = await marketFor(owner, id, p.country);
  return {
    country: p.country,
    countryName: countryName(p.country),
    beneficiaryName: p.beneficiaryName?.slice(0, 120) || null,
    bankName: p.bankName?.slice(0, 120) || null,
    amount:
      typeof p.amount === "number" && p.amount > 0 ? String(p.amount) : null,
    currency: p.currency ?? null,
    ...readiness(p.country, market),
  };
}

// ── 2. Quote ──────────────────────────────────────────────────────────────

export type CashOutQuote = {
  quoteId: string;
  country: string;
  countryName: string;
  beneficiaryName: string | null;
  bankName: string | null;
  fiatAmount: string;
  fiatCurrency: string;
  /** What the owner pays, USDC base units, and as text. */
  units: string;
  usdc: string;
  exchangeRate: string;
  fees: Record<string, string>;
  expiresAt: string;
  /** The wallet's USDC right now, so the screen can say if it is short. */
  walletUnits: string;
  walletTrustline: boolean;
  /** Gaian's own pre-flight, when it answered. */
  maxNextUsd: number | null;
};

type LimitsAnswer = {
  countries?: {
    country: string;
    canTransact: boolean;
    maxNextTransactionUsd: number;
    dailyRemainingUsd: number;
  }[];
  velocity?: { remaining: number; retryAfterSeconds: number };
};

function amountNumber(text: string): number {
  const t = text.trim().replace(/[\s,]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t))
    throw new GaianError(
      "Enter the amount the recipient should get, like 50000 or 12.50.",
      "BAD_AMOUNT",
      400,
    );
  const n = Number(t);
  if (!(n > 0))
    throw new GaianError("Enter an amount above zero.", "BAD_AMOUNT", 400);
  return n;
}

/**
 * Gaian's binding price for paying this QR this amount. Asked only after the
 * market is approved and Gaian's own limits say yes, so the refusal a person
 * meets is the one that explains itself.
 */
export async function quoteQr(
  owner: string,
  input: { qr: string; amount: string },
): Promise<CashOutQuote> {
  const { address, usdc } = await ownerWallet(owner);
  const qrString = qrText(input.qr);
  const amount = amountNumber(input.amount);
  const id = await userId(owner);
  const p = await gaian<ParseAnswer>("POST", "/api/v2/parseQr", {
    body: { qrString, userId: id },
  });
  if (!p?.isValid || !p.country)
    throw new GaianError(
      "Gaian could not read that QR. Scan it again, or paste all of its text.",
      "QR_INVALID",
      400,
    );
  const ready = readiness(p.country, await marketFor(owner, id, p.country));
  if (!ready.ready) throw new GaianError(ready.words, "USER_NOT_ELIGIBLE", 403);

  const limits = await gaian<LimitsAnswer>("GET", "/api/v2/limits/user", {
    query: { userId: id, country: p.country },
  }).catch((e: unknown) => {
    // The pre-flight is a courtesy: if it does not answer, the quote itself
    // still enforces every limit, and says so in its own refusal.
    if (e instanceof GaianError) return null;
    throw e;
  });
  const lim = limits?.countries?.find((c) => c.country === p.country);
  if (limits?.velocity && limits.velocity.remaining <= 0)
    throw new GaianError(
      `Gaian allows only a few payments a minute. Try again in ${limits.velocity.retryAfterSeconds} seconds.`,
      "ERR_USER_RATE_LIMIT_EXCEEDED",
      429,
    );
  if (lim && !lim.canTransact)
    throw new GaianError(
      `Gaian will not take another payment to ${countryName(p.country)} right now: you have ${lim.dailyRemainingUsd} USD left today and at most ${lim.maxNextTransactionUsd} USD per payment.`,
      "ERR_DAILY_LIMIT_EXCEEDED",
      403,
    );

  const answer = await gaian<Partial<QuoteAnswer>>("POST", "/api/v2/quote", {
    body: {
      qrString,
      amount,
      country: p.country,
      chainId: STELLAR_CHAIN_ID,
      settlementCurrency: "USDC",
      userId: id,
      fromAddress: address,
    },
  });
  const q = readQuote(answer);
  if (!q.ok) throw new GaianError(q.reason, "BAD_ANSWER", 200);

  await getDb()
    .insert(gaianQuotes)
    .values({
      id: q.quoteId,
      owner,
      country: q.country || p.country,
      fiatAmount: q.fiatAmount,
      fiatCurrency: q.fiatCurrency,
      settlementUnits: q.units.toString(),
      exchangeRate: q.exchangeRate,
      fees: q.fees,
      beneficiaryName: q.beneficiaryName,
      bankName: q.bankName,
      fromAddress: address,
      expiresAt: q.expiresAt,
    })
    .onConflictDoNothing();

  const h = await walletHoldings(address, usdc);
  return {
    quoteId: q.quoteId,
    country: q.country || p.country,
    countryName: countryName(q.country || p.country),
    beneficiaryName: q.beneficiaryName,
    bankName: q.bankName,
    fiatAmount: q.fiatAmount,
    fiatCurrency: q.fiatCurrency,
    units: q.units.toString(),
    usdc: unitsText(q.units),
    exchangeRate: q.exchangeRate,
    fees: q.fees,
    expiresAt: q.expiresAt.toISOString(),
    walletUnits: h.assetUnits.toString(),
    walletTrustline: h.trustline,
    maxNextUsd: lim?.maxNextTransactionUsd ?? null,
  };
}

// ── 3. Place the order, and hand the wallet Gaian's transaction ───────────

export type PreparedOrder = {
  orderId: string;
  xdr: string;
  sendMax: string | null;
};

export async function prepareCashOut(
  owner: string,
  input: { quoteId: string; payWith: "USDC" | "XLM" },
): Promise<PreparedOrder> {
  const { address, usdc } = await ownerWallet(owner);
  const env = getServerEnv();

  const [quote] = await getDb()
    .select()
    .from(gaianQuotes)
    .where(
      and(eq(gaianQuotes.id, input.quoteId), eq(gaianQuotes.owner, owner)),
    );
  if (!quote || quote.usedAt)
    throw new GaianError(
      "That quote was already used, or is not yours. Get a new one.",
      "CONFLICT",
      409,
    );
  if (quote.expiresAt.getTime() < Date.now())
    throw new GaianError(
      "That quote expired: Gaian holds a price for two minutes. Get a new one.",
      "CONFLICT",
      409,
    );
  if (quote.fromAddress !== address)
    throw new ChainMismatchError(
      "That quote was made for a different wallet. Get a new one.",
    );

  // Checked before the quote is spent, so a short wallet costs nothing.
  const h = await walletHoldings(address, usdc);
  const units = BigInt(quote.settlementUnits);
  if (input.payWith === "USDC" && h.assetUnits < units)
    throw new PayerNotReadyError(
      `Your wallet holds ${unitsText(h.assetUnits)} USDC and this needs ${unitsText(units)}. Move the difference from your balance to your wallet first.`,
    );

  // Claim it: one order per quote, even when two tabs press Pay at once.
  const [claimed] = await getDb()
    .update(gaianQuotes)
    .set({ usedAt: new Date() })
    .where(and(eq(gaianQuotes.id, quote.id), isNull(gaianQuotes.usedAt)))
    .returning({ id: gaianQuotes.id });
  if (!claimed)
    throw new GaianError(
      "That quote was already used. Get a new one.",
      "CONFLICT",
      409,
    );

  const answer = await gaian<Partial<OrderAnswer>>("POST", "/api/v2/orders", {
    body: { quoteId: quote.id, sourceAsset: input.payWith },
  });
  const order = readOrder(answer, {
    usdc,
    quotedUnits: units,
    payWith: input.payWith,
    depositAddress: env.GAIAN_STELLAR_DEPOSIT || undefined,
  });
  if (!order.ok) throw new ChainMismatchError(order.reason);

  const expected = {
    owner: address,
    depositAddress: order.depositAddress,
    memo: order.memo,
    usdc,
    units: order.units,
    expiresAt: Math.floor(order.expiresAt.getTime() / 1000),
    pay:
      input.payWith === "XLM"
        ? { asset: "XLM" as const, sendMaxUnits: order.sendMaxUnits ?? 0n }
        : { asset: "USDC" as const },
  };
  const check = checkGaianPayment(
    readPayment(order.xdr),
    expected,
    Math.floor(Date.now() / 1000),
  );
  if (!check.ok) throw new ChainMismatchError(check.reason);

  await getDb()
    .insert(gaianOrders)
    .values({
      id: order.orderId,
      owner,
      quoteId: quote.id,
      country: quote.country,
      fiatAmount: quote.fiatAmount,
      fiatCurrency: quote.fiatCurrency,
      settlementUnits: order.units.toString(),
      exchangeRate: quote.exchangeRate,
      fees: quote.fees,
      beneficiaryName: quote.beneficiaryName,
      bankName: quote.bankName,
      depositAddress: order.depositAddress,
      memo: order.memo,
      payWith: input.payWith,
      sendMaxUnits: order.sendMaxUnits?.toString() ?? null,
      expiresAt: order.expiresAt,
      status: order.status,
      statusLabel: order.statusLabel || orderStatus(order.status).label,
    })
    .onConflictDoNothing();
  await audit(owner, "gaian.order", {
    orderId: order.orderId,
    country: quote.country,
    units: order.units.toString(),
    payWith: input.payWith,
  });
  return {
    orderId: order.orderId,
    xdr: order.xdr,
    sendMax: order.sendMaxUnits === null ? null : unitsText(order.sendMaxUnits),
  };
}

// ── 4. Submit what the wallet signed, then verify ─────────────────────────

type VerifyAnswer = {
  status?: number;
  statusLabel?: string;
  message?: string;
  reasonCode?: string;
};

type OrderStatusAnswer = { status?: number; statusLabel?: string };

/** How long verification is retried with the same hash, while Gaian says "pending". */
const VERIFY_TRIES = 6;
const VERIFY_GAP_MS = 2000;

export async function completeCashOut(
  owner: string,
  input: { orderId: string; signedXdr: string },
  options: { gapMs?: number } = {},
) {
  const { address, usdc, c } = await ownerWallet(owner);
  const [row] = await getDb()
    .select()
    .from(gaianOrders)
    .where(
      and(eq(gaianOrders.id, input.orderId), eq(gaianOrders.owner, owner)),
    );
  if (!row) throw new GaianError("No such order.", "NOT_FOUND", 404);
  if (row.txHash)
    throw new GaianError(
      "That order was already paid. Its status is below.",
      "CONFLICT",
      409,
    );

  // The wallet signs what it signs: hold the signed transaction to the same
  // order before it goes anywhere.
  const check = checkGaianPayment(
    readPayment(input.signedXdr),
    {
      owner: address,
      depositAddress: row.depositAddress,
      memo: row.memo,
      usdc,
      units: BigInt(row.settlementUnits),
      expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
      pay:
        row.payWith === "XLM"
          ? {
              asset: "XLM",
              // The ceiling the owner was shown, stored when the order was
              // placed — not read off the signed copy, which would let a
              // changed transaction vouch for itself.
              sendMaxUnits: BigInt(row.sendMaxUnits ?? "0"),
            }
          : { asset: "USDC" },
    },
    Math.floor(Date.now() / 1000),
  );
  if (!check.ok) throw new ChainMismatchError(check.reason);

  const hash = await submit(input.signedXdr);
  await getDb()
    .update(gaianOrders)
    .set({ txHash: hash, updatedAt: new Date() })
    .where(eq(gaianOrders.id, row.id));
  await audit(owner, "gaian.paid", { orderId: row.id, hash });

  const gap = options.gapMs ?? VERIFY_GAP_MS;
  let verified: VerifyAnswer | null = null;
  for (let i = 0; i < VERIFY_TRIES; i++) {
    verified = await gaian<VerifyAnswer>(
      "POST",
      `/api/v2/orders/${encodeURIComponent(row.id)}/verify`,
      { body: { transactionHash: hash } },
    ).catch((e: unknown) => {
      if (e instanceof GaianError) return null;
      throw e;
    });
    // HTTP 200 does not mean verified: 0 is "try the same hash again".
    if (verified && verified.status !== 0) break;
    if (i < VERIFY_TRIES - 1) await sleep(gap);
  }
  if (verified?.status === 2)
    await getDb()
      .update(gaianOrders)
      .set({
        status: 20,
        statusLabel: "failed",
        reason: (verified.reasonCode || verified.message || "").slice(0, 120),
        updatedAt: new Date(),
      })
      .where(eq(gaianOrders.id, row.id));
  else await refreshOrder(row.id);

  const [after] = await getDb()
    .select()
    .from(gaianOrders)
    .where(eq(gaianOrders.id, row.id));
  return {
    hash,
    url: txUrl(c.network, hash),
    order: orderView(after),
  };
}

// ── 5. Follow it to the end ───────────────────────────────────────────────

/**
 * Move an order to the status Gaian reports, from the screen, the poll or
 * the webhook — one rule for all three: a terminal status is never left, so
 * a late or replayed event cannot reopen a finished order. Tells the owner
 * once, when it ends.
 */
export async function applyStatus(
  orderId: string,
  status: number,
  statusLabel: string,
): Promise<boolean> {
  const terminal = [10, 20, 21, 22];
  const [row] = await getDb()
    .update(gaianOrders)
    .set({
      status,
      statusLabel: statusLabel || orderStatus(status).label,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(gaianOrders.id, orderId),
        sql`${gaianOrders.status} not in (10, 20, 21, 22)`,
      ),
    )
    .returning();
  if (!row) return false;
  if (terminal.includes(status)) await tellOwner(row.id);
  return true;
}

async function tellOwner(orderId: string) {
  const [row] = await getDb()
    .update(gaianOrders)
    .set({ notifiedAt: new Date() })
    .where(and(eq(gaianOrders.id, orderId), isNull(gaianOrders.notifiedAt)))
    .returning();
  if (!row) return;
  await notifyCashOut(row.owner, {
    orderId: row.id,
    status: row.status,
    fiat: `${row.fiatAmount} ${row.fiatCurrency}`,
    usdc: unitsText(BigInt(row.settlementUnits)),
    to: row.beneficiaryName,
  }).catch((e: unknown) => console.error("[gaian] could not notify:", e));
}

export async function refreshOrder(orderId: string): Promise<void> {
  const o = await gaian<OrderStatusAnswer>(
    "GET",
    `/api/v2/orders/${encodeURIComponent(orderId)}`,
  ).catch((e: unknown) => {
    if (e instanceof GaianError) return null;
    throw e;
  });
  if (o && typeof o.status === "number")
    await applyStatus(orderId, o.status, o.statusLabel ?? "");
}

/** The owner's refresh button: only their own order. */
export async function refreshMyOrder(owner: string, orderId: string) {
  const [row] = await getDb()
    .select({ id: gaianOrders.id })
    .from(gaianOrders)
    .where(and(eq(gaianOrders.id, orderId), eq(gaianOrders.owner, owner)));
  if (!row) throw new GaianError("No such order.", "NOT_FOUND", 404);
  await refreshOrder(row.id);
}

/**
 * The poll the webhook is backed by: every paid order that has not ended and
 * was last touched over two minutes ago. A lost webhook cannot leave an
 * order "processing" forever.
 */
export async function pollOpenOrders(limit = 20): Promise<number> {
  if (!gaianConfig()) return 0;
  const rows = await getDb()
    .select({ id: gaianOrders.id })
    .from(gaianOrders)
    .where(
      and(
        isNotNull(gaianOrders.txHash),
        sql`${gaianOrders.status} not in (10, 20, 21, 22)`,
        lt(gaianOrders.updatedAt, sql`now() - interval '2 minutes'`),
      ),
    )
    .limit(limit);
  for (const r of rows) await refreshOrder(r.id);
  return rows.length;
}

/** A user event: read that owner's markets again. The payload is not kept. */
export async function refreshMarketsFor(gaianUserId: string): Promise<void> {
  const [row] = await getDb()
    .select({ owner: gaianUsers.owner })
    .from(gaianUsers)
    .where(eq(gaianUsers.gaianUserId, gaianUserId));
  if (!row) return;
  await marketFor(row.owner, gaianUserId, "").catch((e: unknown) => {
    if (!(e instanceof GaianError)) throw e;
  });
}

// ── The list ──────────────────────────────────────────────────────────────

export type CashOutOrder = {
  id: string;
  createdAt: string;
  country: string;
  countryName: string;
  beneficiaryName: string | null;
  bankName: string | null;
  fiatAmount: string;
  fiatCurrency: string;
  usdc: string;
  payWith: "USDC" | "XLM";
  status: number;
  statusLabel: string;
  sentence: string;
  terminal: boolean;
  ok: boolean;
  reason: string | null;
  txUrl: string | null;
};

function orderView(row: typeof gaianOrders.$inferSelect): CashOutOrder {
  const s = orderStatus(row.status);
  let network: "testnet" | "mainnet" = "testnet";
  try {
    network = config().network;
  } catch {}
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    country: row.country,
    countryName: countryName(row.country),
    beneficiaryName: row.beneficiaryName,
    bankName: row.bankName,
    fiatAmount: row.fiatAmount,
    fiatCurrency: row.fiatCurrency,
    usdc: unitsText(BigInt(row.settlementUnits)),
    payWith: row.payWith,
    status: row.status,
    statusLabel: row.statusLabel,
    sentence:
      row.status === 20 && row.reason
        ? `${s.sentence} Gaian said: ${row.reason}.`
        : !row.txHash && !s.terminal
          ? "Placed, not paid. Nothing was sent from your wallet."
          : s.sentence,
    terminal: s.terminal,
    ok: row.status === 10,
    reason: row.reason,
    txUrl: row.txHash ? txUrl(network, row.txHash) : null,
  };
}

export async function listCashOuts(owner: string): Promise<CashOutOrder[]> {
  const rows = await getDb()
    .select()
    .from(gaianOrders)
    .where(eq(gaianOrders.owner, owner))
    .orderBy(desc(gaianOrders.createdAt))
    .limit(30);
  return rows.map(orderView);
}
