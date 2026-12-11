import "server-only";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { sharesFor } from "../../../../features/stellar/grow";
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

// A DeFindex vault holding one asset. Read from the vault's own source
// (defindex-io/stellar-contracts vault/src, commit 8cf9428):
//
//   deposit(amounts_desired: Vec<i128>, amounts_min: Vec<i128>, from, invest: bool)
//   withdraw(withdraw_shares: i128, min_amounts_out: Vec<i128>, from)
//
// Both `from.require_auth()`. The vault is its own share token (`balance`,
// `total_supply`), and `fetch_total_managed_funds()` reports each asset's
// `total_amount`, so a share is worth total_amount / total_supply. Events:
// topics ("DeFindexVault", "deposit" | "withdraw"), data a struct carrying
// `depositor`, `amounts`, `df_tokens_minted` or `withdrawer`,
// `df_tokens_burned`, `amounts_withdrawn`.
//
// A deposit takes exactly `amounts_desired` but promises no minimum of
// shares, so the event's `df_tokens_minted` is the price actually paid. A
// withdrawal sets `min_amounts_out` to 99.5% of the value at today's price,
// so it fails rather than pay out much less than the screen said.

const SLIPPAGE_BPS = 50n;

const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
const vecI128 = (v: bigint) => xdr.ScVal.scvVec([i128(v)]);

type Managed = { asset: string; total_amount: bigint }[];

async function totals(vault: string) {
  const [supply, managed] = await Promise.all([
    simulateView(vault, "total_supply", []) as Promise<bigint>,
    simulateView(vault, "fetch_total_managed_funds", []) as Promise<Managed>,
  ]);
  return {
    supply: BigInt(supply ?? 0n),
    total: BigInt(managed?.[0]?.total_amount ?? 0n),
  };
}

export const defindex: Adapter = {
  async position(venue, address): Promise<Position> {
    const [shares, { supply, total }, wallet] = await Promise.all([
      simulateView(venue.contract, "balance", [
        addr(address),
      ]) as Promise<bigint>,
      totals(venue.contract),
      simulateView(venue.asset, "balance", [addr(address)]).catch(
        () => 0n,
      ) as Promise<bigint | null>,
    ]);
    const worth = (s: bigint) => (supply === 0n ? 0n : (s * total) / supply);
    return {
      shares: BigInt(shares ?? 0n),
      worth,
      walletUnits: BigInt(wallet ?? 0n),
      aprBps: null,
      utilizationBps: null,
      cashUnits: null,
      priceE12: supply === 0n ? null : (total * 1_000_000_000_000n) / supply,
      supplyOpen: true,
      supplyReason: null,
      notes: [],
      issuerValueUnits: null,
    };
  },

  async prepareSupply(venue, address, units) {
    return prepareInvoke(address, venue.contract, "deposit", [
      vecI128(units),
      vecI128(units),
      addr(address),
      // Put it to work in the vault's strategies at once, rather than idle.
      xdr.ScVal.scvBool(true),
    ]);
  },

  async prepareWithdraw(venue, address, plan, position) {
    const { supply, total } = await totals(venue.contract);
    const shares =
      plan.units === null
        ? plan.maxShares
        : sharesFor(plan.units, supply, total);
    if (shares <= 0n)
      throw new InvoiceNotPayableError("There is nothing to take back.");
    if (shares > plan.maxShares)
      throw new InvoiceNotPayableError(
        "That is more than you may take back here.",
      );
    const expected = position.worth(shares);
    const min = (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n;
    return prepareInvoke(address, venue.contract, "withdraw", [
      i128(shares),
      vecI128(min),
      addr(address),
    ]);
  },

  asked(venue, address, signedXdr) {
    const call = decodeCall(signedXdr);
    const fail = () => {
      throw new ChainMismatchError(
        "That is not the transaction you were given. Start again.",
      );
    };
    if (call.contractId !== venue.contract || call.source !== address) fail();
    if (call.fn === "deposit") {
      const [desired, min, from] = call.args as [bigint[], bigint[], string];
      if (
        from !== address ||
        !Array.isArray(desired) ||
        desired.length !== 1 ||
        !Array.isArray(min) ||
        min.length !== 1
      )
        fail();
      return { kind: "supply", units: BigInt(desired[0]) };
    }
    if (call.fn === "withdraw") {
      const [shares, mins, from] = call.args as [bigint, bigint[], string];
      if (from !== address || !Array.isArray(mins) || mins.length !== 1) fail();
      return { kind: "withdraw", shares: BigInt(shares) };
    }
    return fail();
  },

  async complete(venue, address, signedXdr) {
    const hash = await submit(signedXdr);
    const { status, ledger } = await readTx(hash);
    if (status !== "SUCCESS" || ledger === null) throw new TxPendingError();
    for (const e of await eventsOfTx(venue.contract, hash, ledger)) {
      const [ns, name] = e.topics as [unknown, unknown];
      if (ns !== "DeFindexVault") continue;
      const d = e.data as Record<string, unknown>;
      if (name === "deposit" && d.depositor === address)
        return {
          hash,
          moved: {
            kind: "supply",
            units: BigInt((d.amounts as bigint[])[0] ?? 0n),
            shares: BigInt(d.df_tokens_minted as bigint),
          },
        };
      if (name === "withdraw" && d.withdrawer === address)
        return {
          hash,
          moved: {
            kind: "withdraw",
            units: BigInt((d.amounts_withdrawn as bigint[])[0] ?? 0n),
            shares: BigInt(d.df_tokens_burned as bigint),
          },
        };
    }
    throw new ChainMismatchError(
      "The vault did not report that move. Nothing was recorded.",
    );
  },
};
