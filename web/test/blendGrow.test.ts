import { describe, expect, it } from "vitest";
import {
  type BlendReserve,
  borrowRate,
  bTokensOf,
  growth,
  positionValue,
  readGrowMove,
  SCALAR_7,
  supplyAprBps,
  unitsToCentsDown,
  utilization,
} from "../src/features/stellar/blend";

// The Grow arithmetic, against a reserve read from Blend's TestnetV2 pool on
// 2026-12-11 (get_reserve on its USDC). The expected figures were worked by
// hand from interest.rs `calc_accrual`:
//   util     = 1 483 729.97 / 1 728 661.90           = 0.8583
//   borrow   = ((0.8583 − 0.7) / 0.25 · 0.1 + 0.03 + 0.0005) · 2.2801527
//            = 0.2139
//   supply   = 0.2139 · 0.8583 · (1 − 0.1 backstop)  = 0.1652 → 1652 bps

const USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const ME = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";

const reserve: BlendReserve = {
  asset: USDC,
  config: {
    index: 3,
    decimals: 7,
    util: 7_000_000,
    r_base: 5_000,
    r_one: 300_000,
    r_two: 1_000_000,
    r_three: 10_000_000,
    enabled: true,
  },
  data: {
    b_rate: 1_076_296_486_553n,
    d_rate: 1_096_009_680_687n,
    ir_mod: 22_801_527n,
    b_supply: 1_606_120_549_225n,
    d_supply: 1_353_756_266_469n,
  },
};

describe("Blend arithmetic", () => {
  it("reads utilisation and the rates off the live reserve", () => {
    expect(utilization(reserve)).toBe(8_583_112n);
    expect(borrowRate(reserve, utilization(reserve))).toBe(2_139_339n);
    expect(supplyAprBps(reserve, 1_000_000)).toBe(1652);
  });

  it("follows each segment of the rate curve", () => {
    const low = borrowRate(reserve, 3_500_000n); // half the target
    // (0.5 · 0.03 + 0.0005) · 2.2801527 = 0.03534
    expect(low).toBe(353_423n);
    const steep = borrowRate(reserve, 9_750_000n); // past 95%
    // 0.5 · 1.0 + 2.2801527 · 0.1305
    expect(steep).toBe(5_000_000n + (22_801_527n * 1_305_000n) / SCALAR_7);
  });

  it("pays nothing when nothing is borrowed", () => {
    const idle = { ...reserve, data: { ...reserve.data, d_supply: 0n } };
    expect(utilization(idle)).toBe(0n);
    expect(supplyAprBps(idle, 1_000_000)).toBe(0);
  });

  it("values a position the way the pool does, rounding down", () => {
    // One bToken at b_rate 1.076296486553 is 1.0762964865 USDC: the last
    // fraction of a base unit is the pool's, not ours.
    expect(positionValue(10_000_000n, reserve.data.b_rate)).toBe(10_762_964n);
    // And on screen, whole cents only: $1.07, not $1.08.
    expect(unitsToCentsDown(10_762_964n)).toBe(107n);
  });

  it("counts supply and collateral, whichever shape the map arrives in", () => {
    expect(
      bTokensOf({ supply: new Map([[3, 10n]]), collateral: new Map() }, 3),
    ).toBe(10n);
    expect(bTokensOf({ supply: { "3": 7n }, collateral: { "3": 5n } }, 3)).toBe(
      12n,
    );
    expect(bTokensOf({ supply: { "1": 7n }, collateral: {} }, 3)).toBe(0n);
    expect(bTokensOf(null, 3)).toBe(0n);
  });

  it("records what the pool says moved, and only for this address and asset", () => {
    const events = [
      { topics: ["supply", USDC, "GOTHER"], data: [1n, 1n] },
      { topics: ["supply", "COTHER", ME], data: [2n, 2n] },
      { topics: ["withdraw", USDC, ME], data: [1_000_123_456n, 929_000_000n] },
    ];
    expect(readGrowMove(events, ME, USDC)).toEqual({
      kind: "withdraw",
      units: 1_000_123_456n,
      bTokens: 929_000_000n,
    });
    expect(readGrowMove(events.slice(0, 2), ME, USDC)).toBeNull();
  });

  it("says what the pool paid: worth now less what went in net", () => {
    expect(
      growth({
        valueUnits: 1_016_500_000n,
        suppliedUnits: 1_000_000_000n,
        withdrawnUnits: 0n,
      }),
    ).toEqual({ principalUnits: 1_000_000_000n, earnedUnits: 16_500_000n });
    // Took everything back, interest included: nothing left, all of it earned.
    expect(
      growth({
        valueUnits: 0n,
        suppliedUnits: 1_000_000_000n,
        withdrawnUnits: 1_016_500_000n,
      }),
    ).toEqual({ principalUnits: -16_500_000n, earnedUnits: 16_500_000n });
  });
});
