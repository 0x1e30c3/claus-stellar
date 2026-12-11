// Reading claus_router's events. Pure: the server fetches them (by
// transaction, or with getEvents), turns topics and data into natives with
// `scValToNative`, and hands them here. Anything in a shape we did not write
// is refused — an event we half understand is not one to post to the books.

import { fromChainTarget } from "./rules";

/** One contract event, already decoded from XDR to natives. */
export type ChainEvent = {
  contractId: string;
  txHash: string;
  ledger: number;
  /** RPC's event id: ordered, and unique across the network. */
  id: string;
  topics: unknown[];
  data: unknown;
};

/** A share as the ledger names it, in USDC base units. */
export type ChainAllocation = { target: string; units: bigint };

export type PaidEvent = {
  kind: "paid";
  paymentId: string;
  merchant: string;
  payer: string;
  units: bigint;
  allocations: ChainAllocation[];
};

export type RefundedEvent = {
  kind: "refunded";
  paymentId: string;
  merchant: string;
  to: string;
  units: bigint;
  allocations: ChainAllocation[];
};

export type WithdrawnEvent = {
  kind: "withdrawn";
  merchant: string;
  target: string;
  to: string;
  units: bigint;
};

/** Money put straight into one balance, from any wallet: not a sale. */
export type DepositedEvent = {
  kind: "deposited";
  merchant: string;
  from: string;
  target: string;
  units: bigint;
};

/** A balance moved from one merchant to another inside the contract. */
export type SentEvent = {
  kind: "sent";
  merchant: string;
  to: string;
  target: string;
  units: bigint;
};

export type RulesSetEvent = {
  kind: "rules_set";
  merchant: string;
  count: number;
};

export class ChainShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainShapeError";
  }
}

const isAddress = (v: unknown): v is string =>
  typeof v === "string" && /^[GC][A-Z2-7]{55}$/.test(v);

function field<T>(
  data: unknown,
  key: string,
  check: (v: unknown) => v is T,
): T {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (!check(value))
    throw new ChainShapeError(
      `The event's "${key}" is not what claus_router writes.`,
    );
  return value;
}

const isBigint = (v: unknown): v is bigint => typeof v === "bigint";
const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number";

function allocations(list: unknown[]): ChainAllocation[] {
  return list.map((item) => {
    const units = field(item, "amount", isBigint);
    if (units < 0n) throw new ChainShapeError("A share was negative.");
    return {
      target: fromChainTarget((item as Record<string, unknown>).target),
      units,
    };
  });
}

/** The event's name, its first topic. */
export const eventName = (e: ChainEvent): string | null =>
  typeof e.topics[0] === "string" ? e.topics[0] : null;

export function readPaid(e: ChainEvent): PaidEvent {
  const [name, paymentId, merchant] = e.topics;
  if (name !== "paid" || e.topics.length !== 3)
    throw new ChainShapeError("Not a paid event.");
  if (typeof paymentId !== "string" || !isAddress(merchant))
    throw new ChainShapeError(
      "A paid event's topics are not what claus_router writes.",
    );
  const units = field(e.data, "amount", isBigint);
  const shares = allocations(field(e.data, "allocations", isArray));
  const sum = shares.reduce((total, a) => total + a.units, 0n);
  if (units <= 0n || sum !== units)
    throw new ChainShapeError(
      "A paid event's shares do not add up to its amount.",
    );
  return {
    kind: "paid",
    paymentId,
    merchant,
    payer: field(e.data, "payer", isAddress),
    units,
    allocations: shares,
  };
}

export function readRefunded(e: ChainEvent): RefundedEvent {
  const [name, paymentId, merchant] = e.topics;
  if (name !== "refunded" || e.topics.length !== 3)
    throw new ChainShapeError("Not a refunded event.");
  if (typeof paymentId !== "string" || !isAddress(merchant))
    throw new ChainShapeError(
      "A refunded event's topics are not what claus_router writes.",
    );
  const units = field(e.data, "amount", isBigint);
  const shares = allocations(field(e.data, "allocations", isArray));
  const sum = shares.reduce((total, a) => total + a.units, 0n);
  if (units <= 0n || sum !== units)
    throw new ChainShapeError(
      "A refunded event's shares do not add up to its amount.",
    );
  return {
    kind: "refunded",
    paymentId,
    merchant,
    to: field(e.data, "to", isAddress),
    units,
    allocations: shares,
  };
}

export function readWithdrawn(e: ChainEvent): WithdrawnEvent {
  const [name, merchant] = e.topics;
  if (name !== "withdrawn" || e.topics.length !== 2 || !isAddress(merchant))
    throw new ChainShapeError("Not a withdrawn event.");
  const units = field(e.data, "amount", isBigint);
  if (units <= 0n) throw new ChainShapeError("A withdrawal of nothing.");
  return {
    kind: "withdrawn",
    merchant,
    target: fromChainTarget((e.data as Record<string, unknown>)?.target),
    to: field(e.data, "to", isAddress),
    units,
  };
}

export function readDeposited(e: ChainEvent): DepositedEvent {
  const [name, merchant] = e.topics;
  if (name !== "deposited" || e.topics.length !== 2 || !isAddress(merchant))
    throw new ChainShapeError("Not a deposited event.");
  const units = field(e.data, "amount", isBigint);
  if (units <= 0n) throw new ChainShapeError("A deposit of nothing.");
  return {
    kind: "deposited",
    merchant,
    from: field(e.data, "from", isAddress),
    target: fromChainTarget((e.data as Record<string, unknown>)?.target),
    units,
  };
}

export function readSent(e: ChainEvent): SentEvent {
  const [name, merchant, to] = e.topics;
  if (
    name !== "sent" ||
    e.topics.length !== 3 ||
    !isAddress(merchant) ||
    !isAddress(to)
  )
    throw new ChainShapeError("Not a sent event.");
  const units = field(e.data, "amount", isBigint);
  if (units <= 0n) throw new ChainShapeError("A send of nothing.");
  return {
    kind: "sent",
    merchant,
    to,
    target: fromChainTarget((e.data as Record<string, unknown>)?.target),
    units,
  };
}

export function readRulesSet(e: ChainEvent): RulesSetEvent {
  const [name, merchant] = e.topics;
  if (name !== "rules_set" || e.topics.length !== 2 || !isAddress(merchant))
    throw new ChainShapeError("Not a rules_set event.");
  return {
    kind: "rules_set",
    merchant,
    count: field(e.data, "count", isNumber),
  };
}
