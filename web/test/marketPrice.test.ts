import { describe, expect, it } from "vitest";
import {
  E7,
  fromFeed,
  fromTrade,
  grouped,
  invert,
  placesFor,
  printE7,
} from "../src/features/markets/price";

// The market page prints prices from an oracle and from the order book.
// Integers all the way: a price that went through a float could print a
// digit neither source said.

describe("market prices", () => {
  it("reads a feed at any precision into dollars, E7", () => {
    expect(fromFeed(1_086_800_000_000_000n, 15)).toBe(10_868_000n);
    expect(fromFeed(108_680n, 5)).toBe(10_868_000n);
    expect(fromFeed(10_868_000n, 7)).toBe(10_868_000n);
    expect(() => fromFeed(0n, 14)).toThrow();
  });

  it("prices one unit from what a trade paid and got", () => {
    // 100 USDC bought 378.4 XLM: one XLM is $0.2642706...
    expect(fromTrade(100n * E7, 3_784_000_000n)).toBe(2_642_706n);
    expect(fromTrade(100n * E7, 0n)).toBeNull();
  });

  it("prints rounded half up, never through a float", () => {
    expect(printE7(10_868_000n, 4)).toBe("1.0868");
    expect(printE7(2_642_750n, 4)).toBe("0.2643");
    expect(printE7(99_999_999n, 2)).toBe("10.00");
    expect(printE7(1n, 7)).toBe("0.0000001");
  });

  it("keeps enough places for a small price to mean something", () => {
    expect(placesFor(10_868_000n)).toBe(4);
    expect(placesFor(500n)).toBe(7);
    expect(placesFor(475_610_555_168n)).toBe(2);
  });

  it("groups thousands for the eye, and only the whole part", () => {
    expect(grouped(printE7(475_610_555_168n, 2))).toBe("47,561.06");
    expect(grouped("1629.4606")).toBe("1,629.4606");
    expect(grouped("0.9242")).toBe("0.9242");
  });

  it("says what a dollar buys, from the same figure", () => {
    expect(printE7(invert(10_820_000n), 4)).toBe("0.9242");
    expect(printE7(invert(6_137n), 2)).toBe("1629.46");
  });
});
