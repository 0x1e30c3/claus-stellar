import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { toDecimal } from "../../../../features/invoices/money";
import {
  measuredAprBps,
  type Venue,
  type VenueKind,
} from "../../../../features/savings/venues";
import type { GrowKind } from "../../../../features/stellar/blend";
import { txUrl } from "../../../../features/stellar/explorer";
import {
  allowance,
  commitmentOpen,
  EVERYTHING,
  progressBps,
  type Split,
  splitByPot,
  warnings,
} from "../../../../features/stellar/grow";
import { centsToUnits } from "../../../../features/stellar/units";
import { newId } from "../../../../lib/ids";
import { getDb } from "../../../db/client";
import {
  auditLog,
  growMoves,
  growSnapshots,
  savingsPrices,
  stellarAccounts,
} from "../../../db/schema";
import { notifyGrowWarning } from "../../notifications/notifications.service";
import { InvoiceNotPayableError } from "../../payments/payments.errors";
import { chainBalance, chainBalances, chainVault } from "../contract";
import {
  BLEND_TEST_USDC,
  blendFaucet,
  checkFaucet,
  config,
  submit,
} from "../rpc";
import type { StellarConfig } from "../stellar.config";
import {
  ChainMismatchError,
  NotActivatedError,
  StellarOffError,
} from "../stellar.errors";
import type { Adapter, Position } from "./adapter";
import { blend } from "./blend";
import { bond } from "./bond";
import { defindex } from "./defindex";

// Savings: what the owner does with money once it is out of the books, in
// one or more venues (a Blend pool, a DeFindex vault, a tokenized bond).
// The rules from the rest of the rail hold everywhere:
//
// - The server signs nothing. Every move is built for the owner's own wallet
//   and recognised on the way back as one we would have built.
// - The chain is the truth. What moved is read from the venue's own event or
//   the transaction's result, and what a position is worth is read from the
//   venue each time it is shown.
// - Nothing here is a ledger posting: the money left Claus's books when it
//   was withdrawn to the owner's wallet.
//
// What this file adds over the adapters is the same everywhere: pots (a move
// set aside for `pos:<slug>`), the pot's lock kept for its savings, the
// allowance a withdrawal is held to, a daily snapshot and price, and the
// warnings.

const ADAPTERS: Record<VenueKind, Adapter> = { blend, defindex, bond };

/** The venues on offer. A config without a list falls back to its one Blend pool. */
export function savingsVenues(c: StellarConfig = config()): Venue[] {
  if (c.venues) return c.venues;
  if (c.blendPool && c.blendAsset)
    return [
      {
        id: "blend",
        kind: "blend",
        name: "Blend",
        contract: c.blendPool,
        asset: c.blendAsset,
        earns: "Interest borrowers pay, at the pool's current rate.",
        risks: [
          "Blend is a third-party lending protocol; a bad loan the backstop cannot cover is a loss to lenders.",
          "When the pool is fully lent, withdrawals wait until borrowers repay.",
        ],
        restriction: null,
      },
    ];
  return [];
}

function venueOf(id?: string | null): Venue {
  const venues = savingsVenues();
  if (venues.length === 0)
    throw new StellarOffError(
      "Savings are off: no venue is set for this network (SAVINGS_VENUES).",
    );
  if (!id) return venues[0];
  const v = venues.find((x) => x.id === id);
  if (!v)
    throw new InvoiceNotPayableError(`"${id}" is not a savings option here.`);
  return v;
}

/** Whether the venue takes the very USDC the pots hold. */
function sameAsset(v: Venue): boolean {
  const c = config();
  return v.asset === c.usdcSac || v.asset === `USDC:${c.usdcIssuer}`;
}

async function wallet(owner: string): Promise<string> {
  const [row] = await getDb()
    .select({ address: stellarAccounts.address })
    .from(stellarAccounts)
    .where(eq(stellarAccounts.owner, owner))
    .limit(1);
  if (!row) throw new NotActivatedError();
  return row.address;
}

type Reading = {
  venue: Venue;
  address: string;
  pos: Position;
  rows: (typeof growMoves.$inferSelect)[];
  split: Split;
};

async function read(
  owner: string,
  venue: Venue,
  address?: string,
): Promise<Reading> {
  const at = address ?? (await wallet(owner));
  const [pos, rows] = await Promise.all([
    ADAPTERS[venue.kind].position(venue, at),
    getDb()
      .select()
      .from(growMoves)
      .where(
        and(eq(growMoves.owner, owner), eq(growMoves.pool, venue.contract)),
      )
      .orderBy(growMoves.createdAt),
  ]);
  return {
    venue,
    address: at,
    pos,
    rows,
    split: splitByPot(
      rows.map((r) => ({
        kind: r.kind,
        pot: r.pot,
        units: BigInt(r.units),
        bTokens: BigInt(r.bTokens),
      })),
      pos.shares,
    ),
  };
}

const cents = (units: bigint) => (units / 100_000n).toString();
/**
 * Earned, as the difference of the two figures shown beside it, so worth −
 * put in = earned on the screen to the cent (rounding the difference itself
 * can disagree by one).
 */
const earned = (value: bigint, principal: bigint) =>
  (BigInt(cents(value)) - BigInt(cents(principal))).toString();
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000));
const today = () => new Date().toISOString().slice(0, 10);

/** A pot's lock as the contract holds it, and its balance there. */
async function potState(address: string, pot: string) {
  const slug = pot.slice(4);
  const [vault, chainUnits] = await Promise.all([
    chainVault(address, slug).catch(() => null),
    chainBalance(address, ["Pot", slug]).catch(() => 0n),
  ]);
  const real = vault && (vault.lockUntil > 0n || vault.goalUnits > 0n);
  return { vault: real ? vault : null, chainUnits };
}

/**
 * What every venue the owner has used holds for each pot, in base units.
 * A pot's goal and its lock are about all of its savings, wherever they are.
 */
async function growingByPot(
  owner: string,
  address: string,
  skip?: Reading,
): Promise<Map<string, bigint>> {
  const used = await getDb()
    .selectDistinct({ pool: growMoves.pool })
    .from(growMoves)
    .where(eq(growMoves.owner, owner));
  const out = new Map<string, bigint>();
  const add = (r: Reading) => {
    for (const p of r.split.pots)
      out.set(p.pot, (out.get(p.pot) ?? 0n) + r.pos.worth(p.bTokens));
  };
  if (skip) add(skip);
  for (const v of savingsVenues()) {
    if (skip && v.id === skip.venue.id) continue;
    if (!used.some((u) => u.pool === v.contract)) continue;
    try {
      add(await read(owner, v, address));
    } catch (e) {
      console.error("[savings] pot total", v.id, e);
    }
  }
  return out;
}

/** The rate: the venue's own when it publishes one, else measured from daily prices. */
async function rateOf(venue: Venue, pos: Position) {
  if (pos.priceE12 !== null) await keepPrice(venue, pos.priceE12);
  if (pos.aprBps !== null)
    return { aprBps: pos.aprBps, source: "pool" as const };
  const rows = await getDb()
    .select()
    .from(savingsPrices)
    .where(eq(savingsPrices.venue, venue.contract))
    .orderBy(desc(savingsPrices.day))
    .limit(60);
  const measured = measuredAprBps(
    rows.map((r) => ({ day: r.day, price: BigInt(r.priceE12) })),
  );
  return measured === null
    ? { aprBps: null, source: "measuring" as const }
    : { aprBps: measured, source: "measured" as const };
}

async function keepPrice(venue: Venue, priceE12: bigint) {
  await getDb()
    .insert(savingsPrices)
    .values({
      venue: venue.contract,
      day: today(),
      priceE12: priceE12.toString(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [savingsPrices.venue, savingsPrices.day],
      set: { priceE12: priceE12.toString(), updatedAt: new Date() },
    });
}

export type VenueSummary = {
  id: string;
  kind: VenueKind;
  name: string;
  earns: string;
  risks: string[];
  restriction: string | null;
  sameAsset: boolean;
};

const summary = (v: Venue): VenueSummary => ({
  id: v.id,
  kind: v.kind,
  name: v.name,
  earns: v.earns,
  risks: v.risks,
  restriction: v.restriction,
  sameAsset: sameAsset(v),
});

/** Whether this venue takes Blend's test USDC, which only Blend's faucet hands out. */
const takesBlendTestUsdc = (v: Venue) =>
  config().network === "testnet" &&
  v.asset === "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";

/**
 * Testnet only: the faucet's transaction for the owner's wallet to sign,
 * already signed by the token's issuer. Claus signs nothing.
 */
export async function prepareFaucet(owner: string) {
  return { xdr: await blendFaucet(await wallet(owner)) };
}

/** Sends the faucet's transaction once it is shown to be only that. */
export async function completeFaucet(owner: string, signedXdr: string) {
  const address = await wallet(owner);
  checkFaucet(signedXdr, address);
  const hash = await submit(signedXdr);
  await audit(owner, "savings.faucet", { tx: hash, asset: BLEND_TEST_USDC });
  return { hash, url: txUrl(config().network, hash) };
}

export type GrowPotView = {
  pot: string;
  label: string;
  chainMinor: string;
  /** This pot's part of this venue. */
  valueMinor: string;
  principalMinor: string;
  earnedMinor: string;
  /** This pot's savings in every venue together. */
  growingEverywhereMinor: string;
  commitment: {
    until: string | null;
    goalMinor: string | null;
    open: boolean;
  } | null;
  /** pot + savings everywhere toward the goal, in basis points. */
  progressBps: number | null;
};

export type GrowWarningView =
  | { kind: "liquidity"; withdrawableMinor: string; valueMinor: string }
  | { kind: "crowded"; utilizationBps: number };

export type GrowView =
  | { available: false; reason: string }
  | {
      available: true;
      network: string;
      venue: VenueSummary;
      venues: VenueSummary[];
      /** The contract (or CODE:ISSUER) money goes into, for the explorer link. */
      pool: string;
      asset: string;
      sameAsset: boolean;
      /** Testnet: this takes Blend's test USDC, which its faucet hands out. */
      faucet: boolean;
      address: string;
      walletMinor: string;
      valueMinor: string;
      principalMinor: string;
      earnedMinor: string;
      valueUnits: string;
      earnedUnits: string;
      aprBps: number | null;
      /** "pool": the venue's own curve; "measured": from daily prices; "measuring": not a week yet. */
      aprSource: "pool" | "measured" | "measuring";
      utilizationBps: number | null;
      withdrawableMinor: string;
      supplyOpen: boolean;
      supplyReason: string | null;
      notes: string[];
      issuerValueMinor: string | null;
      warnings: GrowWarningView[];
      loose: {
        valueMinor: string;
        principalMinor: string;
        earnedMinor: string;
      };
      pots: GrowPotView[];
      drifted: boolean;
      history: {
        day: string;
        valueMinor: string;
        principalMinor: string;
        aprBps: number;
      }[];
      moves: {
        id: string;
        kind: GrowKind;
        pot: string | null;
        amount: string;
        at: string;
        url: string;
      }[];
    };

/** One venue: the owner's position, by pot, against what they put in. */
export async function growView(
  owner: string,
  venueId?: string | null,
): Promise<GrowView> {
  let venue: Venue;
  try {
    venue = venueOf(venueId);
  } catch (e) {
    if (e instanceof StellarOffError)
      return { available: false, reason: e.message };
    throw e;
  }
  const r = await read(owner, venue);
  const valueUnits = r.pos.worth(r.pos.shares);
  let principalUnits = 0n;
  for (const row of r.rows)
    principalUnits +=
      row.kind === "supply" ? BigInt(row.units) : -BigInt(row.units);
  const earnedUnits = valueUnits - principalUnits;
  const rate = await rateOf(venue, r.pos);

  const chainPots = (await chainBalances(r.address).catch(() => []))
    .filter((b) => b.target[0] === "Pot")
    .map((b) => `pos:${b.target[1]}`);
  const names = new Set([...chainPots, ...r.split.pots.map((s) => s.pot)]);
  const everywhere = await growingByPot(owner, r.address, r);
  const now = nowSeconds();
  const pots: GrowPotView[] = await Promise.all(
    [...names].map(async (pot) => {
      const share = r.split.pots.find((s) => s.pot === pot);
      const worth = share ? r.pos.worth(share.bTokens) : 0n;
      const principal = share?.principalUnits ?? 0n;
      const growing = everywhere.get(pot) ?? 0n;
      const { vault, chainUnits } = await potState(r.address, pot);
      return {
        pot,
        label: pot.slice(4),
        chainMinor: cents(chainUnits),
        valueMinor: cents(worth),
        principalMinor: cents(principal),
        earnedMinor: earned(worth, principal),
        growingEverywhereMinor: cents(growing),
        commitment: vault
          ? {
              until:
                vault.lockUntil > 0n
                  ? new Date(Number(vault.lockUntil) * 1000).toISOString()
                  : null,
              goalMinor: vault.goalUnits > 0n ? cents(vault.goalUnits) : null,
              open: commitmentOpen(vault, chainUnits, growing, now),
            }
          : null,
        progressBps:
          vault && vault.goalUnits > 0n
            ? progressBps(chainUnits + growing, vault.goalUnits)
            : null,
      };
    }),
  );
  pots.sort((a, b) => a.label.localeCompare(b.label));

  await snapshot(owner, venue.contract, {
    valueUnits,
    principalUnits,
    aprBps: rate.aprBps ?? 0,
    utilizationBps: r.pos.utilizationBps ?? 0,
  });
  const history = await getDb()
    .select()
    .from(growSnapshots)
    .where(
      and(
        eq(growSnapshots.owner, owner),
        eq(growSnapshots.pool, venue.contract),
      ),
    )
    .orderBy(desc(growSnapshots.day))
    .limit(90);

  const cash = r.pos.cashUnits;
  const looseValue = r.pos.worth(r.split.looseBTokens);
  const c = config();
  return {
    available: true,
    network: c.network,
    venue: summary(venue),
    venues: savingsVenues().map(summary),
    pool: venue.contract,
    asset: venue.asset,
    sameAsset: sameAsset(venue),
    faucet: takesBlendTestUsdc(venue),
    address: r.address,
    walletMinor: cents(r.pos.walletUnits),
    valueMinor: cents(valueUnits),
    principalMinor: cents(principalUnits),
    earnedMinor: earned(valueUnits, principalUnits),
    valueUnits: valueUnits.toString(),
    earnedUnits: earnedUnits.toString(),
    aprBps: rate.aprBps,
    aprSource: rate.source,
    utilizationBps: r.pos.utilizationBps,
    withdrawableMinor: cents(
      cash !== null && cash < valueUnits ? cash : valueUnits,
    ),
    supplyOpen: r.pos.supplyOpen,
    supplyReason: r.pos.supplyReason,
    notes: r.pos.notes,
    issuerValueMinor:
      r.pos.issuerValueUnits === null ? null : cents(r.pos.issuerValueUnits),
    warnings:
      cash === null
        ? []
        : warnings({
            valueUnits,
            availableUnits: cash,
            utilizationBps: r.pos.utilizationBps ?? 0,
          }).map((w) =>
            w.kind === "liquidity"
              ? {
                  kind: "liquidity",
                  withdrawableMinor: cents(w.withdrawableUnits),
                  valueMinor: cents(w.valueUnits),
                }
              : w,
          ),
    loose: {
      valueMinor: cents(looseValue),
      principalMinor: cents(r.split.loosePrincipalUnits),
      earnedMinor: earned(looseValue, r.split.loosePrincipalUnits),
    },
    pots,
    drifted: r.split.drifted,
    history: history.reverse().map((h) => ({
      day: h.day,
      valueMinor: cents(BigInt(h.valueUnits)),
      principalMinor: cents(BigInt(h.principalUnits)),
      aprBps: h.aprBps,
    })),
    moves: r.rows
      .slice(-10)
      .reverse()
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        pot: row.pot,
        amount: toDecimal(BigInt(cents(BigInt(row.units)))),
        at: row.createdAt.toISOString(),
        url: txUrl(c.network, row.id),
      })),
  };
}

export type SavingsOverview =
  | { available: false; reason: string }
  | {
      available: true;
      venues: (VenueSummary & {
        valueMinor: string | null;
        earnedMinor: string | null;
        aprBps: number | null;
        aprSource: "pool" | "measured" | "measuring" | null;
        supplyOpen: boolean;
        error: string | null;
      })[];
      totalMinor: string;
      earnedMinor: string;
    };

/** Every venue side by side: the owner's worth in each, its rate, whether it takes deposits. */
export async function savingsOverview(owner: string): Promise<SavingsOverview> {
  const venues = savingsVenues();
  if (venues.length === 0)
    return {
      available: false,
      reason:
        "Savings are off: no venue is set for this network (SAVINGS_VENUES).",
    };
  const address = await wallet(owner);
  let total = 0n;
  let earnedCents = 0n;
  const rows = await Promise.all(
    venues.map(async (v) => {
      try {
        const r = await read(owner, v, address);
        const value = r.pos.worth(r.pos.shares);
        let principal = 0n;
        for (const row of r.rows)
          principal +=
            row.kind === "supply" ? BigInt(row.units) : -BigInt(row.units);
        total += value;
        earnedCents += BigInt(cents(value)) - BigInt(cents(principal));
        const rate = await rateOf(v, r.pos);
        return {
          ...summary(v),
          valueMinor: cents(value),
          earnedMinor: earned(value, principal),
          aprBps: rate.aprBps,
          aprSource: rate.source,
          supplyOpen: r.pos.supplyOpen,
          error: null,
        };
      } catch (e) {
        return {
          ...summary(v),
          valueMinor: null,
          earnedMinor: null,
          aprBps: null,
          aprSource: null,
          supplyOpen: false,
          error: e instanceof Error ? e.message : "Could not be read.",
        };
      }
    }),
  );
  return {
    available: true,
    venues: rows,
    totalMinor: cents(total),
    earnedMinor: earnedCents.toString(),
  };
}

/** Today's reading, kept once a day (the latest reading of the day wins). */
async function snapshot(
  owner: string,
  pool: string,
  s: {
    valueUnits: bigint;
    principalUnits: bigint;
    aprBps: number;
    utilizationBps: number;
  },
) {
  if (s.valueUnits === 0n && s.principalUnits === 0n) return;
  const values = {
    valueUnits: s.valueUnits.toString(),
    principalUnits: s.principalUnits.toString(),
    aprBps: s.aprBps,
    utilizationBps: s.utilizationBps,
    updatedAt: new Date(),
  };
  await getDb()
    .insert(growSnapshots)
    .values({ owner, pool, day: today(), ...values })
    .onConflictDoUpdate({
      target: [growSnapshots.owner, growSnapshots.pool, growSnapshots.day],
      set: values,
    });
}

/** A pot this owner's contract holds, or a refusal in words. */
async function ownPot(address: string, pot: string) {
  if (!/^pos:[a-z0-9][a-z0-9-]{0,40}$/.test(pot))
    throw new InvoiceNotPayableError(`"${pot}" is not a pot.`);
  const held = (await chainBalances(address).catch(() => [])).some(
    (b) => b.target[0] === "Pot" && b.target[1] === pot.slice(4),
  );
  if (!held)
    throw new InvoiceNotPayableError(
      "That pot is not one your contract holds. Turn it on in your split rules first.",
    );
}

/** What one withdrawal for `pot` (or loose money) may take from this venue now. */
async function withdrawAllowance(
  owner: string,
  r: Reading,
  pot: string | null,
) {
  if (!pot)
    return allowance({
      pot: null,
      split: r.split,
      worth: r.pos.worth,
      open: true,
    });
  const growing = (await growingByPot(owner, r.address, r)).get(pot) ?? 0n;
  const { vault, chainUnits } = await potState(r.address, pot);
  return allowance({
    pot,
    split: r.split,
    worth: r.pos.worth,
    open: commitmentOpen(vault, chainUnits, growing, nowSeconds()),
    until:
      vault && vault.lockUntil > 0n
        ? new Date(Number(vault.lockUntil) * 1000).toISOString().slice(0, 10)
        : null,
  });
}

/**
 * The unsigned move for the owner's wallet. `amountMinor: null` on a
 * withdrawal means all that this pot (or the loose money) may give. `pot`
 * sets a deposit aside for a pot, or takes from that pot's share. A venue
 * with a restriction (a bond) needs `eligible: true`: the owner's own
 * statement that they may hold it, recorded in the audit log.
 */
export async function prepareGrow(
  owner: string,
  input: {
    venue?: string | null;
    kind: GrowKind;
    amountMinor: bigint | null;
    pot?: string | null;
    eligible?: boolean;
  },
) {
  const venue = venueOf(input.venue);
  const r = await read(owner, venue);
  const pot = input.pot ?? null;
  if (pot) await ownPot(r.address, pot);
  const adapter = ADAPTERS[venue.kind];
  if (input.kind === "supply") {
    if (input.amountMinor === null || input.amountMinor <= 0n)
      throw new InvoiceNotPayableError("Say how much to put in.");
    if (!r.pos.supplyOpen)
      throw new InvoiceNotPayableError(
        r.pos.supplyReason ?? "It takes no deposits now.",
      );
    if (venue.restriction && !input.eligible)
      throw new InvoiceNotPayableError(venue.restriction);
    const units = centsToUnits(input.amountMinor);
    if (r.pos.walletUnits < units)
      throw new InvoiceNotPayableError(
        "Your wallet does not hold that much of the token this takes.",
      );
    if (venue.restriction)
      await audit(owner, "savings.eligible", { venue: venue.id });
    return { xdr: await adapter.prepareSupply(venue, r.address, units) };
  }
  const allowed = await withdrawAllowance(owner, r, pot);
  if (!allowed.ok) throw new InvoiceNotPayableError(allowed.reason);
  let units: bigint | null = null;
  if (input.amountMinor !== null) {
    if (input.amountMinor <= 0n)
      throw new InvoiceNotPayableError("Enter an amount above zero.");
    units = centsToUnits(input.amountMinor);
    if (units > allowed.maxUnits)
      throw new InvoiceNotPayableError(
        `That is more than ${pot ? "this pot has here" : "is here outside your pots"}: ${toDecimal(BigInt(cents(allowed.maxUnits)))} USDC.`,
      );
  }
  const cash = r.pos.cashUnits;
  const want = units ?? allowed.maxUnits;
  if (cash !== null && want > cash && !(units === null && allowed.whole))
    throw new InvoiceNotPayableError(
      `It can pay out ${toDecimal(BigInt(cents(cash)))} USDC right now; the rest is lent out. Take back less, or try again after borrowers repay.`,
    );
  return {
    xdr: await adapter.prepareWithdraw(
      venue,
      r.address,
      { units, maxShares: allowed.maxShares, whole: allowed.whole },
      r.pos,
    ),
  };
}

/**
 * Sends a signed move after the adapter has recognised it as one it would
 * have built, and, for a withdrawal, after holding it to the allowance
 * again: a signed transaction need not be the one we built. Then records what
 * the chain says moved.
 */
export async function completeGrow(
  owner: string,
  signedXdr: string,
  options: { venue?: string | null; pot?: string | null } = {},
) {
  const venue = venueOf(options.venue);
  const address = await wallet(owner);
  const pot = options.pot ?? null;
  const adapter = ADAPTERS[venue.kind];
  const asked = adapter.asked(venue, address, signedXdr);
  if (pot) await ownPot(address, pot);
  if (asked.kind === "withdraw") {
    const r = await read(owner, venue, address);
    const allowed = await withdrawAllowance(owner, r, pot);
    if (!allowed.ok) throw new InvoiceNotPayableError(allowed.reason);
    const over =
      "everything" in asked
        ? !allowed.whole
        : "shares" in asked
          ? asked.shares > allowed.maxShares
          : asked.units > allowed.maxUnits && asked.units !== EVERYTHING;
    if (over)
      throw new ChainMismatchError(
        "That withdrawal takes more than this pot may give. Start again.",
      );
  }
  const { hash, moved } = await adapter.complete(venue, address, signedXdr);
  const db = getDb();
  await db
    .insert(growMoves)
    .values({
      id: hash,
      owner,
      address,
      pool: venue.contract,
      asset: venue.asset,
      kind: moved.kind,
      units: moved.units.toString(),
      bTokens: moved.shares.toString(),
      pot,
    })
    .onConflictDoNothing();
  await audit(owner, `stellar.grow.${moved.kind}`, {
    tx: hash,
    venue: venue.id,
    units: moved.units.toString(),
    pot,
  });
  return {
    hash,
    url: txUrl(config().network, hash),
    kind: moved.kind,
    amount: toDecimal(BigInt(cents(moved.units))),
  };
}

async function audit(
  owner: string,
  action: string,
  detail: Record<string, unknown>,
) {
  await getDb().insert(auditLog).values({
    id: newId(),
    owner,
    proposalId: null,
    action,
    actor: "owner",
    detail,
  });
}

/**
 * The cron's look at every position in every venue: today's snapshot and
 * price, and an email when a position cannot be paid out in full or its pool
 * is nearly fully lent (at most one a day per owner and kind).
 */
export async function watchGrow(): Promise<{
  watched: number;
  warned: number;
}> {
  let venues: Venue[];
  try {
    venues = savingsVenues();
  } catch {
    return { watched: 0, warned: 0 };
  }
  // Every venue's price, every day, whether anyone has used it yet: a vault's
  // or a bond's rate is measured from these, and a week has to pass first.
  const reader = config().readAccount;
  if (reader)
    for (const v of venues) {
      try {
        const pos = await ADAPTERS[v.kind].position(v, reader);
        if (pos.priceE12 !== null) await keepPrice(v, pos.priceE12);
      } catch (e) {
        console.error("[savings] price", v.id, e);
      }
    }
  const rows = await getDb()
    .selectDistinct({ owner: growMoves.owner, pool: growMoves.pool })
    .from(growMoves);
  let warned = 0;
  let watched = 0;
  for (const { owner, pool } of rows) {
    const venue = venues.find((v) => v.contract === pool);
    if (!venue) continue;
    watched++;
    try {
      const v = await growView(owner, venue.id);
      if (!v.available) continue;
      for (const w of v.warnings) {
        await notifyGrowWarning(owner, w);
        warned++;
      }
    } catch (e) {
      console.error("[savings] watch", owner, venue.id, e);
    }
  }
  return { watched, warned };
}
