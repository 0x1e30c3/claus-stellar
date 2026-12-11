import "server-only";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  available,
  type BlendPositions,
  type BlendReserve,
  bTokensOf,
  type GrowKind,
  positionValue,
  REQUEST,
  readGrowMove,
  supplyAprBps,
  utilization,
} from "../../../../features/stellar/blend";
import { EVERYTHING } from "../../../../features/stellar/grow";
import { InvoiceNotPayableError } from "../../payments/payments.errors";
import {
  decodeCall,
  eventsOfTx,
  prepareInvoke,
  readTx,
  simulateView,
  submit,
} from "../rpc";
import { ChainMismatchError, TxPendingError } from "../stellar.errors";
import { type Adapter, addr, type Position } from "./adapter";

// A Blend v2 pool. `submit` with the owner as from, spender and to; one
// Supply (0) or Withdraw (1) request; the pool's own event says what moved.
// Pool status (pool/src/pool/status.rs): above 3 (frozen) a supply is
// refused, 2 and 3 are on ice (borrowing stops), and no status ever blocks a
// withdrawal; only utilisation at 100% does.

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

const STATUS: Record<number, string> = {
  2: "The pool is on ice (set by its admin): new borrowing is paused. Withdrawals still work.",
  3: "The pool is on ice: its backstop is below what Blend requires, so new borrowing is paused. Withdrawals still work.",
  4: "The pool is frozen by its admin: it takes no new deposits. Withdrawals still work.",
  5: "The pool is frozen: its backstop is being withdrawn, so it takes no new deposits. Withdrawals still work.",
  6: "The pool is still being set up and takes no deposits yet.",
};

type DecodedRequest = { address: string; amount: bigint; request_type: number };

export const blend: Adapter = {
  async position(venue, address): Promise<Position> {
    const [reserve, poolConfig, positions, wallet] = await Promise.all([
      simulateView(venue.contract, "get_reserve", [
        addr(venue.asset),
      ]) as Promise<BlendReserve>,
      simulateView(venue.contract, "get_config", []) as Promise<{
        bstop_rate: number;
        status?: number;
      }>,
      simulateView(venue.contract, "get_positions", [
        addr(address),
      ]) as Promise<BlendPositions | null>,
      simulateView(venue.asset, "balance", [addr(address)]).catch(
        () => 0n,
      ) as Promise<bigint | null>,
    ]);
    const bRate = BigInt(reserve.data.b_rate);
    const status = Number(poolConfig.status ?? 0);
    return {
      shares: bTokensOf(positions, reserve.config.index),
      worth: (shares) => positionValue(shares, bRate),
      walletUnits: BigInt(wallet ?? 0n),
      aprBps: supplyAprBps(reserve, poolConfig.bstop_rate),
      utilizationBps: Number(utilization(reserve) / 1_000n),
      cashUnits: available(reserve),
      priceE12: bRate,
      supplyOpen: status <= 3,
      supplyReason:
        status > 3
          ? (STATUS[status] ?? "The pool takes no deposits now.")
          : null,
      notes: STATUS[status] ? [STATUS[status]] : [],
      issuerValueUnits: null,
    };
  },

  async prepareSupply(venue, address, units) {
    return prepareInvoke(address, venue.contract, "submit", [
      addr(address),
      addr(address),
      addr(address),
      xdr.ScVal.scvVec([requestVal("supply", venue.asset, units)]),
    ]);
  },

  async prepareWithdraw(venue, address, plan, position) {
    let units: bigint;
    if (plan.units === null)
      units = plan.whole ? EVERYTHING : position.worth(plan.maxShares);
    else units = plan.units;
    if (units !== EVERYTHING && units > position.worth(plan.maxShares))
      throw new InvoiceNotPayableError(
        "That is more than you may take back here.",
      );
    return prepareInvoke(address, venue.contract, "submit", [
      addr(address),
      addr(address),
      addr(address),
      xdr.ScVal.scvVec([requestVal("withdraw", venue.asset, units)]),
    ]);
  },

  asked(venue, address, signedXdr) {
    const call = decodeCall(signedXdr);
    const [from, spender, to, requests] = call.args as [
      string,
      string,
      string,
      DecodedRequest[],
    ];
    const request = Array.isArray(requests) ? requests[0] : undefined;
    const type = Number(request?.request_type);
    if (
      call.contractId !== venue.contract ||
      call.fn !== "submit" ||
      call.source !== address ||
      from !== address ||
      spender !== address ||
      to !== address ||
      !Array.isArray(requests) ||
      requests.length !== 1 ||
      !request ||
      request.address !== venue.asset ||
      (type !== REQUEST.supply && type !== REQUEST.withdraw)
    )
      throw new ChainMismatchError(
        "That is not the transaction you were given. Start again.",
      );
    const amount = BigInt(request.amount);
    if (type === REQUEST.supply) return { kind: "supply", units: amount };
    return amount === EVERYTHING
      ? { kind: "withdraw", everything: true }
      : { kind: "withdraw", units: amount };
  },

  async complete(venue, address, signedXdr) {
    const hash = await submit(signedXdr);
    const { status, ledger } = await readTx(hash);
    if (status !== "SUCCESS" || ledger === null) throw new TxPendingError();
    const move = readGrowMove(
      await eventsOfTx(venue.contract, hash, ledger),
      address,
      venue.asset,
    );
    if (!move)
      throw new ChainMismatchError(
        "The pool did not report that move. Nothing was recorded.",
      );
    return {
      hash,
      moved: { kind: move.kind, units: move.units, shares: move.bTokens },
    };
  },
};
