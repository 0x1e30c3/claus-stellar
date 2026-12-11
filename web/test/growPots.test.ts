import { describe, expect, it } from "vitest";
import { available, type BlendReserve } from "../src/features/stellar/blend";
import {
  allowance,
  CROWDED_BPS,
  commitmentOpen,
  EVERYTHING,
  progressBps,
  splitByPot,
  type TaggedMove,
  warnings,
} from "../src/features/stellar/grow";

// The rules of Grow per pot, pure: whose share of the one Blend position is
// whose, what a withdrawal may take, when a pot's lock lets go, and what is
// worth a warning. blend.service.ts only fetches; these decide.

const USDC = 10_000_000n; // base units per USDC
const RATE_1 = 1_000_000_000_000n; // b_rate 1.0 (12 decimals)
const RATE_115 = 1_150_000_000_000n; // b_rate 1.15

const supply = (pot: string | null, usdc: bigint, b = usdc): TaggedMove => ({
  kind: "supply",
  pot,
  units: usdc * USDC,
  bTokens: b * USDC,
});
const withdraw = (pot: string | null, usdc: bigint, b: bigint): TaggedMove => ({
  kind: "withdraw",
  pot,
  units: usdc * USDC,
  bTokens: b * USDC,
});

describe("splitting one position by pot", () => {
  it("counts each pot in the pool's own share unit, and leaves the rest loose", () => {
    const split = splitByPot(
      [
        supply("pos:emergency", 100n),
        supply(null, 50n),
        supply("pos:car", 30n),
      ],
      180n * USDC,
    );
    expect(split.drifted).toBe(false);
    expect(split.pots).toEqual([
      {
        pot: "pos:emergency",
        bTokens: 100n * USDC,
        principalUnits: 100n * USDC,
      },
      { pot: "pos:car", bTokens: 30n * USDC, principalUnits: 30n * USDC },
    ]);
    expect(split.looseBTokens).toBe(50n * USDC);
    expect(split.loosePrincipalUnits).toBe(50n * USDC);
  });

  it("takes a pot's withdrawal out of that pot alone, at the bTokens the pool burned", () => {
    // 100 in at 1.0; later 46 USDC out at 1.15 burns 40 bTokens.
    const split = splitByPot(
      [supply("pos:emergency", 100n), withdraw("pos:emergency", 46n, 40n)],
      60n * USDC,
    );
    expect(split.pots[0]).toMatchObject({
      bTokens: 60n * USDC,
      principalUnits: 54n * USDC,
    });
    expect(split.looseBTokens).toBe(0n);
  });

  it("scales every pot down, and says so, when money left Blend outside Claus", () => {
    const split = splitByPot(
      [supply("pos:a", 60n), supply("pos:b", 40n)],
      50n * USDC, // someone withdrew half directly in Blend
    );
    expect(split.drifted).toBe(true);
    expect(split.pots.map((p) => p.bTokens)).toEqual([30n * USDC, 20n * USDC]);
    expect(split.looseBTokens).toBe(0n);
  });
});

describe("what one withdrawal may take", () => {
  const split = splitByPot(
    [supply("pos:emergency", 100n), supply(null, 50n)],
    150n * USDC,
  );

  it("gives a pot only its own share, worth today's rate", () => {
    const a = allowance({
      pot: "pos:emergency",
      split,
      bRate: RATE_115,
      open: true,
    });
    expect(a).toEqual({ ok: true, maxUnits: 115n * USDC, all: 115n * USDC });
  });

  it("gives a locked pot nothing, and says why in words", () => {
    const a = allowance({
      pot: "pos:emergency",
      split,
      bRate: RATE_1,
      open: false,
      until: "2027-06-01",
    });
    expect(a.ok).toBe(false);
    if (!a.ok) {
      expect(a.reason).toMatch(/locked until 2027-06-01/);
      expect(a.reason).toMatch(/Blend itself would pay it out/);
    }
  });

  it("lets loose money take only what is not set aside, so 'all' cannot empty a pot", () => {
    const a = allowance({ pot: null, split, bRate: RATE_1, open: true });
    expect(a).toEqual({ ok: true, maxUnits: 50n * USDC, all: 50n * USDC });
  });

  it("asks the pool for everything only when nothing is set aside", () => {
    const loose = splitByPot([supply(null, 10n)], 10n * USDC);
    expect(
      allowance({ pot: null, split: loose, bRate: RATE_1, open: true }),
    ).toEqual({
      ok: true,
      maxUnits: EVERYTHING,
      all: EVERYTHING,
    });
  });

  it("refuses a pot with nothing growing, and loose money when it is all set aside", () => {
    const allSetAside = splitByPot([supply("pos:car", 10n)], 10n * USDC);
    expect(
      allowance({
        pot: "pos:boat",
        split: allSetAside,
        bRate: RATE_1,
        open: true,
      }).ok,
    ).toBe(false);
    expect(
      allowance({ pot: null, split: allSetAside, bRate: RATE_1, open: true })
        .ok,
    ).toBe(false);
  });
});

describe("a pot's lock, kept for its Grow money", () => {
  const now = 1_800_000_000n;
  it("opens on the date, as the contract's does", () => {
    const vault = { lockUntil: now - 1n, goalUnits: 0n };
    expect(commitmentOpen(vault, 0n, 0n, now)).toBe(true);
    expect(commitmentOpen({ ...vault, lockUntil: now + 1n }, 0n, 0n, now)).toBe(
      false,
    );
  });

  it("counts what is growing toward the goal, as well as what is in the pot", () => {
    const vault = { lockUntil: now + 86_400n, goalUnits: 500n * USDC };
    expect(commitmentOpen(vault, 300n * USDC, 150n * USDC, now)).toBe(false);
    expect(commitmentOpen(vault, 300n * USDC, 200n * USDC, now)).toBe(true);
  });

  it("is open when there is no lock at all", () => {
    expect(commitmentOpen(null, 0n, 0n, now)).toBe(true);
  });

  it("measures progress toward the goal, capped at all of it", () => {
    expect(progressBps(250n, 1_000n)).toBe(2_500);
    expect(progressBps(1_500n, 1_000n)).toBe(10_000);
    expect(progressBps(1n, 0n)).toBe(0);
  });
});

describe("what is worth a warning", () => {
  it("says when the pool cannot pay out the whole position today", () => {
    expect(
      warnings({
        valueUnits: 100n * USDC,
        availableUnits: 40n * USDC,
        utilizationBps: 9_990,
      }),
    ).toEqual([
      {
        kind: "liquidity",
        withdrawableUnits: 40n * USDC,
        valueUnits: 100n * USDC,
      },
    ]);
  });

  it("says when the pool is nearly fully lent, before that bites", () => {
    expect(
      warnings({
        valueUnits: 100n * USDC,
        availableUnits: 1_000n * USDC,
        utilizationBps: CROWDED_BPS,
      }),
    ).toEqual([{ kind: "crowded", utilizationBps: CROWDED_BPS }]);
  });

  it("says nothing about an ordinary pool, or to someone with nothing in it", () => {
    expect(
      warnings({
        valueUnits: 100n * USDC,
        availableUnits: 1_000n * USDC,
        utilizationBps: 7_000,
      }),
    ).toEqual([]);
    expect(
      warnings({ valueUnits: 0n, availableUnits: 0n, utilizationBps: 10_000 }),
    ).toEqual([]);
  });

  it("reads the pool's cash as supplied less lent", () => {
    const reserve = {
      data: {
        b_rate: RATE_1,
        d_rate: RATE_1,
        b_supply: 1_000n * USDC,
        d_supply: 700n * USDC,
        ir_mod: 0n,
      },
    } as unknown as BlendReserve;
    expect(available(reserve)).toBe(300n * USDC);
  });
});
