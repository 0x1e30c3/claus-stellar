import "server-only";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { and, eq } from "drizzle-orm";
import { toDecimal } from "../../../features/invoices/money";
import {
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
import { centsToUnits } from "../../../features/stellar/units";
import { newId } from "../../../lib/ids";
import { getDb } from "../../db/client";
import { auditLog, growMoves, stellarAccounts } from "../../db/schema";
import { InvoiceNotPayableError } from "../payments/payments.errors";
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

/** i128::MAX: a withdrawal for more than the position pays out all of it. */
const EVERYTHING = (1n << 127n) - 1n;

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
      moves: {
        id: string;
        kind: GrowKind;
        amount: string;
        at: string;
        url: string;
      }[];
    };

/** The owner's position in the pool, read from the chain, against what they put in. */
export async function growView(owner: string): Promise<GrowView> {
  let p: Pool;
  try {
    p = blend();
  } catch (e) {
    if (e instanceof StellarOffError)
      return { available: false, reason: e.message };
    throw e;
  }
  const address = await wallet(owner);
  const [reserve, poolConfig, positions, walletUnits] = await Promise.all([
    simulateView(p.pool, "get_reserve", [
      addr(p.asset),
    ]) as Promise<BlendReserve>,
    simulateView(p.pool, "get_config", []) as Promise<{ bstop_rate: number }>,
    simulateView(p.pool, "get_positions", [
      addr(address),
    ]) as Promise<BlendPositions | null>,
    simulateView(p.asset, "balance", [addr(address)]).catch(
      () => 0n,
    ) as Promise<bigint | null>,
  ]);
  const bTokens = bTokensOf(positions, reserve.config.index);
  const valueUnits = positionValue(bTokens, BigInt(reserve.data.b_rate));

  const rows = await getDb()
    .select()
    .from(growMoves)
    .where(and(eq(growMoves.owner, owner), eq(growMoves.pool, p.pool)))
    .orderBy(growMoves.createdAt);
  let supplied = 0n;
  let withdrawn = 0n;
  for (const r of rows)
    if (r.kind === "supply") supplied += BigInt(r.units);
    else withdrawn += BigInt(r.units);
  const { principalUnits, earnedUnits } = growth({
    valueUnits,
    suppliedUnits: supplied,
    withdrawnUnits: withdrawn,
  });

  const c = config();
  return {
    available: true,
    network: c.network,
    pool: p.pool,
    asset: p.asset,
    sameAsset: p.asset === c.usdcSac,
    address,
    walletMinor: unitsToCentsDown(BigInt(walletUnits ?? 0n)).toString(),
    valueMinor: unitsToCentsDown(valueUnits).toString(),
    principalMinor: unitsToCentsDown(principalUnits).toString(),
    earnedMinor: unitsToCentsDown(earnedUnits).toString(),
    valueUnits: valueUnits.toString(),
    earnedUnits: earnedUnits.toString(),
    aprBps: supplyAprBps(reserve, poolConfig.bstop_rate),
    utilizationBps: Number(utilization(reserve) / 1_000n),
    moves: rows
      .slice(-10)
      .reverse()
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        amount: toDecimal(unitsToCentsDown(BigInt(r.units))),
        at: r.createdAt.toISOString(),
        url: txUrl(c.network, r.id),
      })),
  };
}

/**
 * The unsigned supply or withdrawal for the owner's wallet: `from`,
 * `spender` and `to` are all the owner, so the pool takes from and pays to
 * no one else. `amountMinor: null` on a withdrawal means all of it.
 */
export async function prepareGrow(
  owner: string,
  input: { kind: GrowKind; amountMinor: bigint | null },
) {
  const p = blend();
  const address = await wallet(owner);
  let units: bigint;
  if (input.amountMinor === null) {
    if (input.kind !== "withdraw")
      throw new InvoiceNotPayableError("Say how much to put in.");
    units = EVERYTHING;
  } else {
    if (input.amountMinor <= 0n)
      throw new InvoiceNotPayableError("Enter an amount above zero.");
    units = centsToUnits(input.amountMinor);
  }
  if (input.kind === "supply") {
    const held = (await simulateView(p.asset, "balance", [addr(address)]).catch(
      () => 0n,
    )) as bigint | null;
    if ((held ?? 0n) < units)
      throw new InvoiceNotPayableError(
        "Your wallet does not hold that much of the pool's USDC.",
      );
  }
  const xdrOut = await prepareInvoke(address, p.pool, "submit", [
    addr(address),
    addr(address),
    addr(address),
    xdr.ScVal.scvVec([requestVal(input.kind, p.asset, units)]),
  ]);
  return { xdr: xdrOut };
}

type DecodedRequest = { address: string; amount: bigint; request_type: number };

/**
 * Sends a signed supply or withdrawal after checking it is one we would
 * have built: this pool, `submit`, the owner's own address in every role,
 * one request, for this asset, of a kind Grow makes. Then reads the pool's
 * event for what actually moved, and records that.
 */
export async function completeGrow(owner: string, signedXdr: string) {
  const p = blend();
  const address = await wallet(owner);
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
    })
    .onConflictDoNothing();
  await db.insert(auditLog).values({
    id: newId(),
    owner,
    proposalId: null,
    action: `stellar.grow.${move.kind}`,
    actor: "owner",
    detail: { tx: hash, pool: p.pool, units: move.units.toString() },
  });
  return {
    hash,
    url: txUrl(config().network, hash),
    kind: move.kind,
    amount: toDecimal(unitsToCentsDown(move.units)),
  };
}
