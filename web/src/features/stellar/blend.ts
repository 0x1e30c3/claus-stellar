// Growing savings in a Blend lending pool: the arithmetic, and nothing else.
//
// Every shape and formula here is read from blend-contracts-v2 (pool/src):
// `Request { request_type, address, amount }` with Supply = 0 and Withdraw = 1
// (pool/actions.rs), `b_rate`/`d_rate` with 12 decimals and the rate
// parameters with 7 (storage.rs), a position's value as
// `b_tokens * b_rate / 1e12` rounded down (reserve.rs `to_asset_from_b_token`),
// and the borrow rate curve from interest.rs `calc_accrual`. The supply rate
// is that borrow rate times utilisation times what the backstop leaves
// (`1 - bstop_rate`), which is how interest reaches suppliers in
// reserve.rs `accrue`. It is a reading of the current curve, not a promise:
// the rate moves with every borrow and repayment.

export const SCALAR_7 = 10_000_000n;
export const SCALAR_12 = 1_000_000_000_000n;

/** pool/actions.rs `RequestType`, the two this app ever sends. */
export const REQUEST = { supply: 0, withdraw: 1 } as const;
export type GrowKind = keyof typeof REQUEST;

/** The pool's `Reserve`, as scValToNative hands it over. */
export type BlendReserve = {
  asset: string;
  config: {
    index: number;
    decimals: number;
    util: number;
    r_base: number;
    r_one: number;
    r_two: number;
    r_three: number;
    enabled: boolean;
  };
  data: {
    b_rate: bigint;
    d_rate: bigint;
    ir_mod: bigint;
    b_supply: bigint;
    d_supply: bigint;
  };
};

/** The pool's `Positions`: reserve index → share balance, per kind. */
export type BlendPositions = {
  supply: Map<number, bigint> | Record<string, bigint>;
  collateral: Map<number, bigint> | Record<string, bigint>;
};

const big = (v: unknown): bigint =>
  typeof v === "bigint" ? v : BigInt(String(v ?? 0));

function shareOf(
  map: Map<number, bigint> | Record<string, bigint> | undefined,
  index: number,
): bigint {
  if (!map) return 0n;
  if (map instanceof Map) return big(map.get(index) ?? 0n);
  return big(map[String(index)] ?? 0n);
}

/**
 * bTokens an address holds in one reserve. Collateral counts too: it is the
 * same supply, only pledged, and this app never pledges, but a wallet that
 * did elsewhere still owns it.
 */
export function bTokensOf(positions: BlendPositions | null, index: number) {
  if (!positions) return 0n;
  return (
    shareOf(positions.supply, index) + shareOf(positions.collateral, index)
  );
}

/** bTokens → underlying base units, rounded down like the pool does. */
export function positionValue(bTokens: bigint, bRate: bigint): bigint {
  return (bTokens * bRate) / SCALAR_12;
}

/** Share of the reserve that is lent out, with 7 decimals (0..1e7). */
export function utilization(reserve: BlendReserve): bigint {
  const supply =
    (big(reserve.data.b_supply) * big(reserve.data.b_rate)) / SCALAR_12;
  const liabilities =
    (big(reserve.data.d_supply) * big(reserve.data.d_rate)) / SCALAR_12;
  if (liabilities === 0n || supply === 0n) return 0n;
  if (liabilities >= supply) return SCALAR_7;
  return (liabilities * SCALAR_7) / supply;
}

/**
 * Cash the reserve holds right now, in base units: what has been supplied
 * less what is lent out. A withdrawal larger than this cannot be paid today.
 */
export function available(reserve: BlendReserve): bigint {
  const supply =
    (big(reserve.data.b_supply) * big(reserve.data.b_rate)) / SCALAR_12;
  const liabilities =
    (big(reserve.data.d_supply) * big(reserve.data.d_rate)) / SCALAR_12;
  return supply > liabilities ? supply - liabilities : 0n;
}

/** The borrow rate at a utilisation, with 7 decimals (interest.rs). */
export function borrowRate(reserve: BlendReserve, util: bigint): bigint {
  const c = reserve.config;
  const target = BigInt(c.util);
  const irMod = big(reserve.data.ir_mod);
  const [rBase, rOne, rTwo, rThree] = [
    c.r_base,
    c.r_one,
    c.r_two,
    c.r_three,
  ].map(BigInt);
  const NINETY_FIVE = 9_500_000n;
  if (util <= target) {
    const scalar = target === 0n ? 0n : (util * SCALAR_7) / target;
    return (((scalar * rOne) / SCALAR_7 + rBase) * irMod) / SCALAR_7;
  }
  if (util <= NINETY_FIVE) {
    const scalar = ((util - target) * SCALAR_7) / (NINETY_FIVE - target);
    return (((scalar * rTwo) / SCALAR_7 + rOne + rBase) * irMod) / SCALAR_7;
  }
  const scalar = ((util - NINETY_FIVE) * SCALAR_7) / 500_000n;
  const extra = (scalar * rThree) / SCALAR_7;
  return extra + (irMod * (rTwo + rOne + rBase)) / SCALAR_7;
}

/**
 * What a supplier earns per year right now, in basis points: the borrow rate
 * times how much is lent out, less the backstop's take.
 */
export function supplyAprBps(reserve: BlendReserve, bstopRate: number): number {
  const util = utilization(reserve);
  const borrow = borrowRate(reserve, util);
  const keep = SCALAR_7 - BigInt(bstopRate);
  const apr = (((borrow * util) / SCALAR_7) * keep) / SCALAR_7; // 7 decimals
  return Number(apr / 1_000n); // 1e7 → basis points (1e4)
}

/** One supply or withdrawal the pool reported, as its event says it happened. */
export type GrowMove = {
  kind: GrowKind;
  /** Underlying base units that actually moved. */
  units: bigint;
  bTokens: bigint;
};

/**
 * Reads the pool's own `supply` / `withdraw` event for this address and
 * asset (events.rs: topics `[name, asset, from]`, data
 * `[tokens, b_tokens]`). The amount recorded is the one the pool says moved:
 * a withdrawal asked for more than the position pays out what there is.
 */
export function readGrowMove(
  events: { topics: unknown[]; data: unknown }[],
  from: string,
  asset: string,
): GrowMove | null {
  for (const e of events) {
    const [name, eventAsset, eventFrom] = e.topics as [
      unknown,
      unknown,
      unknown,
    ];
    if (name !== "supply" && name !== "withdraw") continue;
    if (eventAsset !== asset || eventFrom !== from) continue;
    if (!Array.isArray(e.data) || e.data.length < 2) continue;
    return {
      kind: name,
      units: big(e.data[0]),
      bTokens: big(e.data[1]),
    };
  }
  return null;
}

/**
 * The plain account a saver wants: what went in, what came out, what it is
 * worth now, and the difference, which is what the pool paid.
 */
export function growth(input: {
  valueUnits: bigint;
  suppliedUnits: bigint;
  withdrawnUnits: bigint;
}) {
  const principal = input.suppliedUnits - input.withdrawnUnits;
  return {
    principalUnits: principal,
    earnedUnits: input.valueUnits - principal,
  };
}

/** Base units (7 decimals) → cents, rounded down: interest is rarely whole cents. */
export function unitsToCentsDown(units: bigint): bigint {
  return units / 100_000n;
}
