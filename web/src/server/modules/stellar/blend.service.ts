import "server-only";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { and, desc, eq } from "drizzle-orm";
import { toDecimal } from "../../../features/invoices/money";
import {
  available,
  type BlendPositions,
  type BlendReserve,
  bTokensOf,
  type GrowKind,
  growth,
  positionValue,
  REQUEST,
  readGrowMove,
  supplyAprBps,
  unitsToCentsDown,
  utilization,
} from "../../../features/stellar/blend";
import { txUrl } from "../../../features/stellar/explorer";
import {
  allowance,
  commitmentOpen,
  EVERYTHING,
  progressBps,
  type Split,
  splitByPot,
  warnings,
} from "../../../features/stellar/grow";
import { centsToUnits } from "../../../features/stellar/units";
import { newId } from "../../../lib/ids";
import { getDb } from "../../db/client";
import {
  auditLog,
  growMoves,
  growSnapshots,
  stellarAccounts,
} from "../../db/schema";
import { notifyGrowWarning } from "../notifications/notifications.service";
import { InvoiceNotPayableError } from "../payments/payments.errors";
import { chainBalance, chainBalances, chainVault } from "./contract";
import {
  config,
  decodeCall,
  eventsOfTx,
  prepareInvoke,
  readTx,
  simulateView,
  submit,
} from "./rpc";
import {
  ChainMismatchError,
  NotActivatedError,
  StellarOffError,
  TxPendingError,
} from "./stellar.errors";

// Grow: savings supplied to a Blend lending pool, where borrowers pay
// interest on them. The same three rules as the rest of the rail:
//
// - The server signs nothing. Every supply and withdrawal is built with the
//   owner's own address as `from`, `spender`, `to` and the source, and signed
//   in their wallet. The position is theirs, in Blend, not Claus's.
// - The chain is the truth. What moved is read from the pool's own event,
//   and what the position is worth is read from the pool each time it is
//   shown. Nothing is estimated and stored.
// - Nothing here is a ledger posting. The money left Claus's books when it
//   was withdrawn to the owner's wallet; Grow is what the owner does with it
//   next, and the screen says so.

type Pool = { pool: string; asset: string };

/** Blend's pool and asset, or why Grow is off. */
function blend(): Pool {
  const c = config();
  if (!c.blendPool || !c.blendAsset)
    throw new StellarOffError(
      "Grow is off: no Blend pool is set for this network (BLEND_POOL_ID, BLEND_ASSET_ID).",
    );
  return { pool: c.blendPool, asset: c.blendAsset };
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

const addr = (a: string) => new Address(a).toScVal();

/** pool/actions.rs `Request`: a struct, so its keys go in sorted order. */
function requestVal(kind: GrowKind, asset: string, units: bigint) {
  const fields: Record<string, xdr.ScVal> = {
    address: addr(asset),
    amount: nativeToScVal(units, { type: "i128" }),
    request_type: nativeToScVal(REQUEST[kind], { type: "u32" }),
  };
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map(
        (key) =>
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol(key),
            val: fields[key],
          }),
      ),
  );
}

export type GrowPotView = {
  /** `pos:<slug>`. */
  pot: string;
  label: string;
  /** What the contract holds in the pot, outside Blend. */
  chainMinor: string;
  /** This pot's part of the Blend position. */
  valueMinor: string;
  principalMinor: string;
  earnedMinor: string;
  /** The pot's lock, applied by Claus to its Grow money as well. */
  commitment: {
    until: string | null;
    goalMinor: string | null;
    open: boolean;
  } | null;
  /** chain + grow toward the goal, in basis points; null without a goal. */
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
      pool: string;
      asset: string;
      /** True when the pool lends the very USDC the pots hold (mainnet). */
      sameAsset: boolean;
      address: string;
      walletMinor: string;
      valueMinor: string;
      principalMinor: string;
      earnedMinor: string;
      /** Exact figures, for whoever wants the fractions of a cent. */
      valueUnits: string;
      earnedUnits: string;
      aprBps: number;
      utilizationBps: number;
      /** What the pool could pay this owner right now. */
      withdrawableMinor: string;
      warnings: GrowWarningView[];
      /** Money growing that is set aside for no pot. */
      loose: {
        valueMinor: string;
        principalMinor: string;
        earnedMinor: string;
      };
      /** Every pot the contract holds, with its part of the position. */
      pots: GrowPotView[];
      /** The position was reduced outside Claus; pot shares are scaled. */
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

type Reading = {
  p: Pool;
  address: string;
  reserve: BlendReserve;
  bRate: bigint;
  bstopRate: number;
  positionBTokens: bigint;
  walletUnits: bigint;
  rows: (typeof growMoves.$inferSelect)[];
  split: Split;
};

/** Everything Grow needs to know, read from the pool and the record. */
async function read(owner: string): Promise<Reading> {
  const p = blend();
  const address = await wallet(owner);
  const [reserve, poolConfig, positions, walletUnits, rows] = await Promise.all(
    [
      simulateView(p.pool, "get_reserve", [
        addr(p.asset),
      ]) as Promise<BlendReserve>,
      simulateView(p.pool, "get_config", []) as Promise<{
        bstop_rate: number;
      }>,
      simulateView(p.pool, "get_positions", [
        addr(address),
      ]) as Promise<BlendPositions | null>,
      simulateView(p.asset, "balance", [addr(address)]).catch(
        () => 0n,
      ) as Promise<bigint | null>,
      getDb()
        .select()
        .from(growMoves)
        .where(and(eq(growMoves.owner, owner), eq(growMoves.pool, p.pool)))
        .orderBy(growMoves.createdAt),
    ],
  );
  const positionBTokens = bTokensOf(positions, reserve.config.index);
  return {
    p,
    address,
    reserve,
    bRate: BigInt(reserve.data.b_rate),
    bstopRate: poolConfig.bstop_rate,
    positionBTokens,
    walletUnits: BigInt(walletUnits ?? 0n),
    rows,
    split: splitByPot(
      rows.map((r) => ({
        kind: r.kind,
        pot: r.pot,
        units: BigInt(r.units),
        bTokens: BigInt(r.bTokens),
      })),
      positionBTokens,
    ),
  };
}

const cents = (units: bigint) => unitsToCentsDown(units).toString();
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000));

/** A pot's lock as the contract holds it, and its balance there. */
async function potState(address: string, pot: string) {
  const slug = pot.slice(4);
  const [vault, chainUnits] = await Promise.all([
    chainVault(address, slug),
    chainBalance(address, ["Pot", slug]).catch(() => 0n),
  ]);
  const real = vault && (vault.lockUntil > 0n || vault.goalUnits > 0n);
  return { vault: real ? vault : null, chainUnits };
}

/** The owner's position in the pool, read from the chain, against what they put in. */
export async function growView(owner: string): Promise<GrowView> {
  let r: Reading;
  try {
    r = await read(owner);
  } catch (e) {
    if (e instanceof StellarOffError)
      return { available: false, reason: e.message };
    throw e;
  }
  const valueUnits = positionValue(r.positionBTokens, r.bRate);
  let supplied = 0n;
  let withdrawn = 0n;
  for (const row of r.rows)
    if (row.kind === "supply") supplied += BigInt(row.units);
    else withdrawn += BigInt(row.units);
  const { principalUnits, earnedUnits } = growth({
    valueUnits,
    suppliedUnits: supplied,
    withdrawnUnits: withdrawn,
  });
  const aprBps = supplyAprBps(r.reserve, r.bstopRate);
  const utilizationBps = Number(utilization(r.reserve) / 1_000n);
  const cash = available(r.reserve);

  // Every pot the contract holds, whether or not anything of it is growing,
  // so the owner can set money aside for one they have not grown before.
  const chainPots = (await chainBalances(r.address).catch(() => []))
    .filter((b) => b.target[0] === "Pot")
    .map((b) => `pos:${b.target[1]}`);
  const names = new Set([...chainPots, ...r.split.pots.map((s) => s.pot)]);
  const now = nowSeconds();
  const pots: GrowPotView[] = await Promise.all(
    [...names].map(async (pot) => {
      const share = r.split.pots.find((s) => s.pot === pot);
      const worth = share ? positionValue(share.bTokens, r.bRate) : 0n;
      const principal = share?.principalUnits ?? 0n;
      const { vault, chainUnits } = await potState(r.address, pot);
      return {
        pot,
        label: pot.slice(4),
        chainMinor: cents(chainUnits),
        valueMinor: cents(worth),
        principalMinor: cents(principal),
        earnedMinor: cents(worth - principal),
        commitment: vault
          ? {
              until:
                vault.lockUntil > 0n
                  ? new Date(Number(vault.lockUntil) * 1000).toISOString()
                  : null,
              goalMinor: vault.goalUnits > 0n ? cents(vault.goalUnits) : null,
              open: commitmentOpen(vault, chainUnits, worth, now),
            }
          : null,
        progressBps:
          vault && vault.goalUnits > 0n
            ? progressBps(chainUnits + worth, vault.goalUnits)
            : null,
      };
    }),
  );
  pots.sort((a, b) => a.label.localeCompare(b.label));

  const looseValue = positionValue(r.split.looseBTokens, r.bRate);
  await snapshot(owner, r.p.pool, {
    valueUnits,
    principalUnits,
    aprBps,
    utilizationBps,
  });
  const history = await getDb()
    .select()
    .from(growSnapshots)
    .where(
      and(eq(growSnapshots.owner, owner), eq(growSnapshots.pool, r.p.pool)),
    )
    .orderBy(desc(growSnapshots.day))
    .limit(90);

  const c = config();
  return {
    available: true,
    network: c.network,
    pool: r.p.pool,
    asset: r.p.asset,
    sameAsset: r.p.asset === c.usdcSac,
    address: r.address,
    walletMinor: cents(r.walletUnits),
    valueMinor: cents(valueUnits),
    principalMinor: cents(principalUnits),
    earnedMinor: cents(earnedUnits),
    valueUnits: valueUnits.toString(),
    earnedUnits: earnedUnits.toString(),
    aprBps,
    utilizationBps,
    withdrawableMinor: cents(cash < valueUnits ? cash : valueUnits),
    warnings: warnings({
      valueUnits,
      availableUnits: cash,
      utilizationBps,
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
      earnedMinor: cents(looseValue - r.split.loosePrincipalUnits),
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
        amount: toDecimal(unitsToCentsDown(BigInt(row.units))),
        at: row.createdAt.toISOString(),
        url: txUrl(c.network, row.id),
      })),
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
  const row = {
    owner,
    pool,
    day: new Date().toISOString().slice(0, 10),
    valueUnits: s.valueUnits.toString(),
    principalUnits: s.principalUnits.toString(),
    aprBps: s.aprBps,
    utilizationBps: s.utilizationBps,
    updatedAt: new Date(),
  };
  await getDb()
    .insert(growSnapshots)
    .values(row)
    .onConflictDoUpdate({
      target: [growSnapshots.owner, growSnapshots.pool, growSnapshots.day],
      set: {
        valueUnits: row.valueUnits,
        principalUnits: row.principalUnits,
        aprBps: row.aprBps,
        utilizationBps: row.utilizationBps,
        updatedAt: row.updatedAt,
      },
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

/** What one withdrawal for `pot` (or loose money) may take right now. */
async function withdrawAllowance(r: Reading, pot: string | null) {
  if (!pot)
    return allowance({ pot: null, split: r.split, bRate: r.bRate, open: true });
  const share = r.split.pots.find((s) => s.pot === pot);
  const worth = share ? positionValue(share.bTokens, r.bRate) : 0n;
  const { vault, chainUnits } = await potState(r.address, pot);
  return allowance({
    pot,
    split: r.split,
    bRate: r.bRate,
    open: commitmentOpen(vault, chainUnits, worth, nowSeconds()),
    until:
      vault && vault.lockUntil > 0n
        ? new Date(Number(vault.lockUntil) * 1000).toISOString().slice(0, 10)
        : null,
  });
}

/**
 * The unsigned supply or withdrawal for the owner's wallet: `from`,
 * `spender` and `to` are all the owner, so the pool takes from and pays to
 * no one else. `amountMinor: null` on a withdrawal means all of what this
 * pot (or the loose money) may give. `pot` sets a supply aside for a pot, or
 * takes a withdrawal out of that pot's share.
 */
export async function prepareGrow(
  owner: string,
  input: { kind: GrowKind; amountMinor: bigint | null; pot?: string | null },
) {
  const r = await read(owner);
  const pot = input.pot ?? null;
  if (pot) await ownPot(r.address, pot);
  let units: bigint;
  if (input.kind === "supply") {
    if (input.amountMinor === null)
      throw new InvoiceNotPayableError("Say how much to put in.");
    if (input.amountMinor <= 0n)
      throw new InvoiceNotPayableError("Enter an amount above zero.");
    units = centsToUnits(input.amountMinor);
    if (r.walletUnits < units)
      throw new InvoiceNotPayableError(
        "Your wallet does not hold that much of the pool's USDC.",
      );
  } else {
    const allowed = await withdrawAllowance(r, pot);
    if (!allowed.ok) throw new InvoiceNotPayableError(allowed.reason);
    if (input.amountMinor === null) units = allowed.all;
    else {
      if (input.amountMinor <= 0n)
        throw new InvoiceNotPayableError("Enter an amount above zero.");
      units = centsToUnits(input.amountMinor);
      if (units > allowed.maxUnits)
        throw new InvoiceNotPayableError(
          `That is more than ${pot ? "this pot has growing" : "is growing outside your pots"}: ${toDecimal(unitsToCentsDown(allowed.maxUnits))} USDC.`,
        );
    }
    const cash = available(r.reserve);
    if (units !== EVERYTHING && units > cash)
      throw new InvoiceNotPayableError(
        `The pool can pay out ${toDecimal(unitsToCentsDown(cash))} USDC right now; the rest is lent out. Take back less, or try again after borrowers repay.`,
      );
  }
  const xdrOut = await prepareInvoke(r.address, r.p.pool, "submit", [
    addr(r.address),
    addr(r.address),
    addr(r.address),
    xdr.ScVal.scvVec([requestVal(input.kind, r.p.asset, units)]),
  ]);
  return { xdr: xdrOut };
}

type DecodedRequest = { address: string; amount: bigint; request_type: number };

/**
 * Sends a signed supply or withdrawal after checking it is one we would
 * have built: this pool, `submit`, the owner's own address in every role,
 * one request, for this asset, of a kind Grow makes, and, for a withdrawal,
 * no more than the pot (or the loose money) may give right now: a signed
 * transaction is checked again here, because it need not be the one we built.
 * Then reads the pool's event for what actually moved, and records that.
 */
export async function completeGrow(
  owner: string,
  signedXdr: string,
  options: { pot?: string | null } = {},
) {
  const p = blend();
  const address = await wallet(owner);
  const pot = options.pot ?? null;
  const call = decodeCall(signedXdr);
  const [from, spender, to, requests] = call.args as [
    string,
    string,
    string,
    DecodedRequest[],
  ];
  const request = Array.isArray(requests) ? requests[0] : undefined;
  if (
    call.contractId !== p.pool ||
    call.fn !== "submit" ||
    call.source !== address ||
    from !== address ||
    spender !== address ||
    to !== address ||
    !Array.isArray(requests) ||
    requests.length !== 1 ||
    !request ||
    request.address !== p.asset ||
    (Number(request.request_type) !== REQUEST.supply &&
      Number(request.request_type) !== REQUEST.withdraw)
  )
    throw new ChainMismatchError(
      "That is not the transaction you were given. Start again.",
    );
  if (pot) await ownPot(address, pot);
  if (Number(request.request_type) === REQUEST.withdraw) {
    const allowed = await withdrawAllowance(await read(owner), pot);
    if (!allowed.ok) throw new InvoiceNotPayableError(allowed.reason);
    const asked = BigInt(request.amount);
    if (asked > allowed.maxUnits)
      throw new ChainMismatchError(
        "That withdrawal takes more than this pot may give. Start again.",
      );
  }

  const hash = await submit(signedXdr);
  const { status, ledger } = await readTx(hash);
  if (status !== "SUCCESS" || ledger === null) throw new TxPendingError();
  const move = readGrowMove(
    await eventsOfTx(p.pool, hash, ledger),
    address,
    p.asset,
  );
  if (!move)
    throw new ChainMismatchError(
      "The pool did not report that move. Nothing was recorded.",
    );

  const db = getDb();
  await db
    .insert(growMoves)
    .values({
      id: hash,
      owner,
      address,
      pool: p.pool,
      asset: p.asset,
      kind: move.kind,
      units: move.units.toString(),
      bTokens: move.bTokens.toString(),
      pot,
    })
    .onConflictDoNothing();
  await db.insert(auditLog).values({
    id: newId(),
    owner,
    proposalId: null,
    action: `stellar.grow.${move.kind}`,
    actor: "owner",
    detail: { tx: hash, pool: p.pool, units: move.units.toString(), pot },
  });
  return {
    hash,
    url: txUrl(config().network, hash),
    kind: move.kind,
    amount: toDecimal(unitsToCentsDown(move.units)),
  };
}

/**
 * The cron's look at every position: today's snapshot for each owner who
 * has ever grown anything, and an email when their position cannot be paid
 * out in full or the pool is nearly fully lent. At most one email a day per
 * owner and kind, through the notification log's own dedupe.
 */
export async function watchGrow(): Promise<{
  watched: number;
  warned: number;
}> {
  try {
    blend();
  } catch {
    return { watched: 0, warned: 0 };
  }
  const owners = await getDb()
    .selectDistinct({ owner: growMoves.owner })
    .from(growMoves);
  let warned = 0;
  for (const { owner } of owners) {
    try {
      const v = await growView(owner);
      if (!v.available) continue;
      for (const w of v.warnings) {
        await notifyGrowWarning(owner, w);
        warned++;
      }
    } catch (e) {
      console.error("[grow] watch", owner, e);
    }
  }
  return { watched: owners.length, warned };
}
