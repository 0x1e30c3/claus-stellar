import "server-only";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  type ChainRule,
  type ChainTarget,
  readChainRule,
} from "../../../features/stellar/rules";
import { config, prepareInvoke, simulateView } from "./rpc";

// claus_router's functions as typed calls. Arguments are built here, by
// hand, so their XDR is exactly the contract's types (types.rs): a struct
// is a map with its keys in sorted order, an enum is a vector whose first
// element is the variant's name.

const addr = (a: string) => new Address(a).toScVal();
const str = (s: string) => nativeToScVal(s, { type: "string" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const u64 = (n: bigint) => nativeToScVal(n, { type: "u64" });
const variant = (name: string, ...fields: xdr.ScVal[]) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...fields]);

export const targetVal = (t: ChainTarget) =>
  t[0] === "Pot" ? variant("Pot", str(t[1])) : variant(t[0]);

/** A struct: keys must be in sorted order or the host refuses it. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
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

export const ruleVal = (r: ChainRule) =>
  struct({
    id: str(r.id),
    kind: variant(r.kind),
    priority: u32(r.priority),
    target: targetVal(r.target),
    value: i128(r.value),
  });

const router = () => config().contractId;

// ── transactions for a wallet to sign ──────────────────────────────────────

export const payTx = (
  payer: string,
  merchant: string,
  paymentId: string,
  units: bigint,
) =>
  prepareInvoke(payer, router(), "pay", [
    addr(payer),
    addr(merchant),
    str(paymentId),
    i128(units),
  ]);

export const setRulesTx = (merchant: string, rules: ChainRule[]) =>
  prepareInvoke(merchant, router(), "set_rules", [
    addr(merchant),
    xdr.ScVal.scvVec(rules.map(ruleVal)),
  ]);

/** A top-up from any wallet: `from` signs and is the source. */
export const depositTx = (
  from: string,
  merchant: string,
  target: ChainTarget,
  units: bigint,
) =>
  prepareInvoke(from, router(), "deposit", [
    addr(from),
    addr(merchant),
    targetVal(target),
    i128(units),
  ]);

/** One merchant's balance to another's, inside the contract. */
export const sendTx = (
  merchant: string,
  target: ChainTarget,
  to: string,
  units: bigint,
) =>
  prepareInvoke(merchant, router(), "send", [
    addr(merchant),
    targetVal(target),
    addr(to),
    i128(units),
  ]);

export const withdrawTx = (
  merchant: string,
  target: ChainTarget,
  to: string,
  units: bigint,
) =>
  prepareInvoke(merchant, router(), "withdraw", [
    addr(merchant),
    targetVal(target),
    addr(to),
    i128(units),
  ]);

export const setVaultTx = (
  merchant: string,
  pot: string,
  lockUntil: bigint,
  goalUnits: bigint,
) =>
  prepareInvoke(merchant, router(), "set_vault", [
    addr(merchant),
    str(pot),
    u64(lockUntil),
    i128(goalUnits),
  ]);

export const refundTx = (merchant: string, paymentId: string, units: bigint) =>
  prepareInvoke(merchant, router(), "refund", [
    addr(merchant),
    str(paymentId),
    i128(units),
  ]);

// ── reads ──────────────────────────────────────────────────────────────────

export async function chainRules(merchant: string): Promise<ChainRule[]> {
  const value = await simulateView(router(), "rules", [addr(merchant)]);
  return (Array.isArray(value) ? value : []).map(readChainRule);
}

/** Each balance the contract keeps for this merchant, in base units. */
export async function chainBalances(
  merchant: string,
): Promise<{ target: ChainTarget; units: bigint }[]> {
  const value = await simulateView(router(), "balances", [addr(merchant)]);
  return (Array.isArray(value) ? value : []).map(
    (a: Record<string, unknown>) => ({
      target: a.target as ChainTarget,
      units: a.amount as bigint,
    }),
  );
}

/** One balance, read directly: a pot the current rules no longer name included. */
export async function chainBalance(
  merchant: string,
  target: ChainTarget,
): Promise<bigint> {
  const value = await simulateView(router(), "balance", [
    addr(merchant),
    targetVal(target),
  ]);
  return typeof value === "bigint" ? value : BigInt((value as number) ?? 0);
}

export async function chainPlatformBalance(): Promise<bigint> {
  return (await simulateView(router(), "platform_balance", [])) as bigint;
}

export async function chainVault(
  merchant: string,
  pot: string,
): Promise<{ lockUntil: bigint; goalUnits: bigint } | null> {
  const value = (await simulateView(router(), "vault", [
    addr(merchant),
    str(pot),
  ])) as {
    lock_until: bigint;
    goal: bigint;
  } | null;
  return value
    ? { lockUntil: BigInt(value.lock_until), goalUnits: value.goal }
    : null;
}

export async function chainRefunded(paymentId: string): Promise<bigint> {
  return (await simulateView(router(), "refunded", [str(paymentId)])) as bigint;
}

/** USDC the router contract holds, according to the token itself. */
export async function routerUsdc(): Promise<bigint> {
  const c = config();
  return (await simulateView(c.usdcSac, "balance", [
    addr(c.contractId),
  ])) as bigint;
}
