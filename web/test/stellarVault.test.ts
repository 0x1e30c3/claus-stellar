import { describe, expect, it } from "vitest";
import { tighter, vaultOpen } from "../src/features/stellar/vault";

// The contract's two answers about a pot's lock (lib.rs `vault_open` and
// `tighter`), as the server reads them. The contract is still the guard.
const v = (lockUntil: bigint, goalUnits: bigint) => ({ lockUntil, goalUnits });

describe("vaultOpen", () => {
  it("is open with no vault, by date, or at its goal", () => {
    expect(vaultOpen(null, 0n, 0n)).toBe(true);
    expect(vaultOpen(v(100n, 0n), 0n, 99n)).toBe(false);
    expect(vaultOpen(v(100n, 0n), 0n, 100n)).toBe(true);
    expect(vaultOpen(v(100n, 50n), 49n, 0n)).toBe(false);
    expect(vaultOpen(v(100n, 50n), 50n, 0n)).toBe(true);
  });
});

describe("tighter", () => {
  it("refuses an earlier date, a lower goal, and a goal where there was none", () => {
    expect(tighter(v(100n, 50n), v(0n, 0n))).toBe(false);
    expect(tighter(v(100n, 50n), v(99n, 50n))).toBe(false);
    expect(tighter(v(100n, 50n), v(100n, 49n))).toBe(false);
    expect(tighter(v(100n, 0n), v(200n, 1_000n))).toBe(false);
  });

  it("accepts the same lock, a later date, a higher goal, or dropping the goal", () => {
    expect(tighter(v(100n, 50n), v(100n, 50n))).toBe(true);
    expect(tighter(v(100n, 50n), v(101n, 60n))).toBe(true);
    expect(tighter(v(100n, 50n), v(100n, 0n))).toBe(true);
    expect(tighter(v(100n, 0n), v(100n, 0n))).toBe(true);
  });
});
