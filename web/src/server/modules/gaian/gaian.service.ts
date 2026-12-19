import "server-only";
import { eq, sql } from "drizzle-orm";
import { getServerEnv } from "../../../env.server";
import { countryName } from "../../../features/gaian/countries";
import { rateE7 } from "../../../features/gaian/rates";
import { marketWords } from "../../../features/gaian/status";
import { newId } from "../../../lib/ids";
import {
  auditLog,
  type GaianMarket,
  type GaianMarketStatus,
  gaianUsers,
  getDb,
} from "../../db/client";
import { gaian, gaianConfig, isSandbox } from "./gaian.client";
import { GaianError, GaianOffError } from "./gaian.errors";

// Gaian: USDC on Stellar out to local money (docs/GAIAN.md). This file holds what
// the dashboard asks of it; the client holds how it is asked.

export type CashOutRate = {
  country: string;
  name: string;
  currency: string;
  /** Local currency per 1 USDC, E7. Indicative: only a quote binds. */
  rateE7: string;
  capturedAt: string;
};

export type CashOutRates =
  | { available: false; reason: string }
  | {
      available: true;
      sandbox: boolean;
      rates: CashOutRate[];
      /** Gaian's answer could not be read for these, so they are left out and said. */
      unreadable: string[];
    };

type RateAnswer = {
  indicativeOnly: boolean;
  rates: {
    country: string;
    fiatCurrency: string;
    settlementCurrency: string;
    exchangeRate: string;
    capturedAt: string;
  }[];
};

/**
 * Gaian's indicative rate for every country it pays out to right now. Which
 * countries appear is Gaian's answer, never a list kept here: a country it
 * leaves out is one it cannot quote at this moment.
 */
export async function cashOutRates(): Promise<CashOutRates> {
  const c = gaianConfig();
  if (!c)
    return {
      available: false,
      reason: "Cash-out through Gaian is not set up on this deployment.",
    };
  let answer: RateAnswer;
  try {
    answer = await gaian<RateAnswer>("GET", "/api/v2/exchange-rate");
  } catch (e) {
    if (e instanceof GaianError) return { available: false, reason: e.message };
    throw e;
  }
  const rates: CashOutRate[] = [];
  const unreadable: string[] = [];
  for (const r of answer?.rates ?? []) {
    const v = r.settlementCurrency === "USDC" ? rateE7(r.exchangeRate) : null;
    if (v === null) {
      unreadable.push(r.country);
      continue;
    }
    rates.push({
      country: r.country,
      name: countryName(r.country),
      currency: r.fiatCurrency,
      rateE7: v.toString(),
      capturedAt: r.capturedAt,
    });
  }
  rates.sort((a, b) => a.name.localeCompare(b.name));
  return { available: true, sandbox: isSandbox(c), rates, unreadable };
}

// ── Verification ──────────────────────────────────────────────────────────
//
// Identity is Gaian's to collect, on its own hosted page (Didit). Claus keeps
// the Gaian user id and the per-market status Gaian reports, read from
// `/users/{id}/markets`, which carries no personal data. `GET /users/{id}`
// answers with name, birth date and address, so it is never called.

const STATUSES = new Set<GaianMarketStatus>([
  "APPROVED",
  "PENDING",
  "NOT_STARTED",
  "REJECTED",
]);

/** Gaian's markets answer, kept to the three fields the screen uses. */
export function readMarkets(raw: unknown): Record<string, GaianMarket> {
  const out: Record<string, GaianMarket> = {};
  const markets = (raw as { markets?: Record<string, unknown> })?.markets;
  for (const [code, value] of Object.entries(markets ?? {})) {
    if (!/^[A-Z]{2}$/.test(code)) continue;
    const v = value as Record<string, unknown>;
    const status = v?.status as GaianMarketStatus;
    if (!STATUSES.has(status)) continue;
    out[code] = {
      status,
      ...(typeof v.rejectReason === "string" && v.rejectReason
        ? { rejectReason: v.rejectReason.slice(0, 200) }
        : {}),
      ...(typeof v.action === "string" && v.action
        ? { action: v.action.slice(0, 40) }
        : {}),
    };
  }
  return out;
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

/**
 * The owner's Gaian user, created the first time it is needed and never
 * twice. Two clicks at once must not make two Gaian users, so the check and
 * the create happen under one advisory lock per owner; the HTTP call is
 * inside it, which holds a connection for at most the client's timeout.
 */
export async function ensureGaianUser(owner: string): Promise<string> {
  if (!gaianConfig()) throw new GaianOffError();
  return getDb().transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`gaian-user:${owner}`}))`,
    );
    const [row] = await tx
      .select({ id: gaianUsers.gaianUserId })
      .from(gaianUsers)
      .where(eq(gaianUsers.owner, owner));
    if (row) return row.id;
    const created = await gaian<{ userId?: string }>("POST", "/api/v2/users");
    const id = created?.userId;
    if (!id)
      throw new GaianError(
        "Gaian did not return a user id.",
        "BAD_ANSWER",
        200,
      );
    await tx.insert(gaianUsers).values({ owner, gaianUserId: id });
    await tx.insert(auditLog).values({
      id: newId(),
      owner,
      action: "gaian.user",
      actor: "owner",
      detail: { gaianUserId: id },
    });
    return id;
  });
}

export type VerificationMarket = {
  country: string;
  name: string;
  status: GaianMarketStatus;
  ready: boolean;
  words: string;
};

export type Verification =
  | { available: false; reason: string }
  | { available: true; sandbox: boolean; linked: false }
  | {
      available: true;
      sandbox: boolean;
      linked: true;
      markets: VerificationMarket[];
      /** Set when this is the last stored reading because Gaian did not answer. */
      stale: string | null;
      checkedAt: string | null;
    };

function listMarkets(
  markets: Record<string, GaianMarket>,
): VerificationMarket[] {
  return Object.entries(markets)
    .map(([country, m]) => ({
      country,
      name: countryName(country),
      status: m.status,
      ...marketWords(m),
    }))
    .sort(
      (a, b) =>
        Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name),
    );
}

/**
 * Where the owner stands with Gaian, read fresh each time. If Gaian does not
 * answer, the last stored reading is shown and says it is old, rather than
 * nothing or a guess.
 */
export async function verification(owner: string): Promise<Verification> {
  const c = gaianConfig();
  if (!c)
    return {
      available: false,
      reason: "Cash-out through Gaian is not set up on this deployment.",
    };
  const sandbox = isSandbox(c);
  const [row] = await getDb()
    .select()
    .from(gaianUsers)
    .where(eq(gaianUsers.owner, owner));
  if (!row) return { available: true, sandbox, linked: false };
  try {
    const markets = readMarkets(
      await gaian(
        "GET",
        `/api/v2/users/${encodeURIComponent(row.gaianUserId)}/markets`,
      ),
    );
    const checkedAt = new Date();
    await getDb()
      .update(gaianUsers)
      .set({ markets, checkedAt, updatedAt: checkedAt })
      .where(eq(gaianUsers.owner, owner));
    return {
      available: true,
      sandbox,
      linked: true,
      markets: listMarkets(markets),
      stale: null,
      checkedAt: checkedAt.toISOString(),
    };
  } catch (e) {
    if (!(e instanceof GaianError)) throw e;
    return {
      available: true,
      sandbox,
      linked: true,
      markets: listMarkets(row.markets ?? {}),
      stale: e.message,
      checkedAt: row.checkedAt?.toISOString() ?? null,
    };
  }
}

/**
 * A fresh link to Gaian's hosted verification. The link is a short-lived
 * session, so it is made on each click, handed to the browser and never
 * stored or logged. It comes back to Settings only over https: a callback to
 * an http origin is not one to hand a verification provider.
 */
export async function verificationLink(
  owner: string,
): Promise<{ url: string }> {
  const userId = await ensureGaianUser(owner);
  const app = getServerEnv().APP_URL?.replace(/\/+$/, "");
  const callbackUrl = app?.startsWith("https://")
    ? `${app}/settings`
    : undefined;
  const answer = await gaian<{ url?: string }>(
    "POST",
    `/api/v2/users/${encodeURIComponent(userId)}/kyc-url`,
    { body: callbackUrl ? { callbackUrl } : {} },
  );
  const url = answer?.url;
  if (!url || !/^https:\/\//.test(url))
    throw new GaianError(
      "Gaian did not return a verification page. Try again.",
      "BAD_ANSWER",
      200,
    );
  await audit(owner, "gaian.verify", { callback: Boolean(callbackUrl) });
  return { url };
}
