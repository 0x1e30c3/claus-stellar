import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildRefundVectors,
  buildSplitVectors,
  refundVectorsJson,
  splitVectorsJson,
} from "./helpers/splitVectors";

// The Soroban contract ports `evaluateSplit` and is tested against
// `contracts/test-vectors/split.json`. This test is the other half: the file
// must be exactly what `evaluateSplit` says today, so a change to either side
// fails a test until both agree.
const FILE = resolve(__dirname, "../../contracts/test-vectors/split.json");
const REFUNDS = resolve(__dirname, "../../contracts/test-vectors/refund.json");

describe("split vectors shared with the contract", () => {
  it("are what evaluateSplit produces today", () => {
    const fresh = splitVectorsJson();
    if (process.env.UPDATE_SPLIT_VECTORS === "1") writeFileSync(FILE, fresh);
    expect(readFileSync(FILE, "utf8")).toBe(fresh);
  });

  it("never lose or invent a cent", () => {
    for (const v of buildSplitVectors()) {
      const total = v.expected.reduce((sum, a) => sum + BigInt(a.cents), 0n);
      expect(total, v.name).toBe(BigInt(v.amountCents));
    }
  });

  it("stay inside what the contract accepts", () => {
    for (const v of buildSplitVectors()) {
      expect(v.rules.length, v.name).toBeLessThanOrEqual(10);
      const bp = v.rules
        .filter((r) => r.kind === "percent")
        .reduce((sum, r) => sum + BigInt(r.value), 0n);
      expect(bp, v.name).toBeLessThanOrEqual(10_000n);
      expect(new Set(v.rules.map((r) => r.id)).size, v.name).toBe(
        v.rules.length,
      );
    }
  });

  it("include refunds that add back up to what was refunded", () => {
    const fresh = refundVectorsJson();
    if (process.env.UPDATE_SPLIT_VECTORS === "1") writeFileSync(REFUNDS, fresh);
    expect(readFileSync(REFUNDS, "utf8")).toBe(fresh);
    for (const v of buildRefundVectors()) {
      for (const step of v.steps) {
        const back = step.expected.reduce(
          (sum, a) => sum + BigInt(a.cents),
          0n,
        );
        expect(back, v.name).toBe(
          BigInt(step.totalCents) - BigInt(step.beforeCents),
        );
      }
    }
  });
});
