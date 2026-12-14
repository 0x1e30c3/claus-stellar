import { describe, expect, it } from "vitest";
import { gaianSentence } from "../src/features/gaian/errors";
import { gapBps, rateE7 } from "../src/features/gaian/rates";
import {
  isPaid,
  isTerminal,
  orderStatus,
  verifyOutcome,
} from "../src/features/gaian/status";

describe("order status", () => {
  it("knows every documented code and its label", () => {
    const labels = [0, 1, 2, 3, 4, 10, 20, 21, 22, 99].map(
      (c) => orderStatus(c).label,
    );
    expect(labels).toEqual([
      "pending",
      "awaiting_deposit",
      "payment_received",
      "queued",
      "processing",
      "completed",
      "failed",
      "cancelled",
      "expired",
      "unknown",
    ]);
  });

  it("stops only on 10, 20, 21 and 22", () => {
    const terminal = [0, 1, 2, 3, 4, 10, 20, 21, 22, 99].filter(isTerminal);
    expect(terminal).toEqual([10, 20, 21, 22]);
  });

  it("keeps asking about a code it has never seen", () => {
    expect(isTerminal(42)).toBe(false);
    expect(orderStatus(42).sentence).toMatch(/does not know \(42\)/);
  });

  it("calls only a completed order paid", () => {
    expect([10, 20, 21, 22, 4].filter(isPaid)).toEqual([10]);
  });
});

describe("verify outcome", () => {
  it("is a separate vocabulary: 1 means verified here", () => {
    expect(verifyOutcome(0)).toBe("pending");
    expect(verifyOutcome(1)).toBe("verified");
    expect(verifyOutcome(2)).toBe("failed");
  });

  it("treats anything else as a failure, not a success", () => {
    expect(verifyOutcome(7)).toBe("failed");
  });
});

describe("error sentences", () => {
  it("says the sandbox's first refusal in words", () => {
    expect(
      gaianSentence("NATIONALITY_REQUIRED", "KYC nationality is required"),
    ).toMatch(/verification first/);
  });

  it("falls back to Gaian's own message for a code it does not know", () => {
    expect(gaianSentence("SOMETHING_NEW", "Gaian says no")).toBe(
      "Gaian says no",
    );
  });
});

describe("rates", () => {
  it("reads Gaian's four-place decimals exactly", () => {
    expect(rateE7("25805.0000")).toBe(258_050_000_000n);
    expect(rateE7("63.5840")).toBe(635_840_000n);
    expect(rateE7("1")).toBe(10_000_000n);
  });

  it("refuses what is not a plain positive decimal", () => {
    for (const bad of ["", "-1", "1e3", "abc", "0", "0.0000", "1.123456789"])
      expect(rateE7(bad)).toBeNull();
  });

  it("measures how far below the market a rate is", () => {
    // Reflector: 1 BRL = $0.18 → $1 buys 5.5555555 BRL. Gaian gives 5.35.
    const gap = gapBps(53_500_000n, 1_800_000n);
    expect(gap).toBe(369); // 3.69% less, truncated toward zero
    // Paying above the market is a negative gap, not hidden.
    expect(gapBps(60_000_000n, 1_800_000n)).toBeLessThan(0);
  });
});
