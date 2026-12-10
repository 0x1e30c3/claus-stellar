import { describe, expect, it } from "vitest";
import {
  centsToUnits,
  formatUsdc,
  UNIT,
  unitsToCents,
} from "../src/features/stellar/units";

describe("Stellar units", () => {
  it("are 100 000 base units to the cent, the contract's UNIT", () => {
    expect(UNIT).toBe(100_000n);
    expect(centsToUnits(2500n)).toBe(250_000_000n);
    expect(unitsToCents(250_000_000n)).toBe(2500n);
  });

  it("round trip every cent amount", () => {
    for (const cents of [0n, 1n, 99n, 100n, 123_456_789n, 10_000_000n])
      expect(unitsToCents(centsToUnits(cents))).toBe(cents);
  });

  it("refuse a fraction of a cent instead of rounding it", () => {
    expect(() => unitsToCents(250_000_001n)).toThrow(/whole number of cents/);
    expect(() => unitsToCents(1n)).toThrow();
  });

  it("refuse a negative payment", () => {
    expect(() => centsToUnits(-1n)).toThrow();
  });

  it("format through money.ts", () => {
    expect(formatUsdc(250_000_000n)).toBe("25.00 USDC");
    expect(formatUsdc(100_000n)).toBe("0.01 USDC");
  });
});
