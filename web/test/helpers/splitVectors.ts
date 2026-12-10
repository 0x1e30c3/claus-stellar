// Builds the split vectors the Soroban contract is tested against
// (`contracts/test-vectors/split.json`). They come from `evaluateSplit`
// itself, so the contract's port is held to the TypeScript and the
// TypeScript cannot change without the file — and so the contract's tests —
// noticing. `test/stellarSplitVectors.test.ts` compares; run it with
// UPDATE_SPLIT_VECTORS=1 to rewrite the file after a deliberate change.

import { reversal } from "../../src/features/refunds/reverse";
import {
  byPriority,
  evaluateSplit,
  type SplitRule,
} from "../../src/features/split/evaluate";

export type VectorRule = {
  id: string;
  target: string;
  kind: "percent" | "fixed";
  value: string;
  priority: number;
};

export type SplitVector = {
  name: string;
  amountCents: string;
  /** Already sorted by `byPriority`, which is how the contract receives them. */
  rules: VectorRule[];
  expected: { target: string; cents: string }[];
};

/** mulberry32: small, seeded, and the same on every machine. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TARGETS = [
  "tax_reserve",
  "platform_fee",
  "pos:emergency",
  "pos:rent",
  "pos:holiday-fund",
];

function rule(
  id: string,
  target: string,
  kind: "percent" | "fixed",
  value: bigint,
  priority: number,
): SplitRule {
  return { id, name: id, target, kind, value, priority };
}

function vector(name: string, amount: bigint, rules: SplitRule[]): SplitVector {
  const sorted = [...rules].sort(byPriority);
  return {
    name,
    amountCents: amount.toString(),
    rules: sorted.map((r) => ({
      id: r.id,
      target: r.target,
      kind: r.kind,
      value: r.value.toString(),
      priority: r.priority,
    })),
    expected: evaluateSplit(amount, sorted).map((a) => ({
      target: a.target,
      cents: a.amountMinor.toString(),
    })),
  };
}

export function buildSplitVectors(): SplitVector[] {
  const out: SplitVector[] = [
    vector("no rules: all to the merchant", 2500n, []),
    vector("one cent, one percent rule", 1n, [
      rule("r1", "tax_reserve", "percent", 2000n, 0),
    ]),
    vector("demo: 20% tax, 10% pot, rest yours", 2500n, [
      rule("tax", "tax_reserve", "percent", 2000n, 0),
      rule("pot", "pos:emergency", "percent", 1000n, 1),
    ]),
    vector("percent adds to exactly 100%", 9999n, [
      rule("a", "tax_reserve", "percent", 3333n, 0),
      rule("b", "pos:rent", "percent", 3333n, 0),
      rule("c", "pos:emergency", "percent", 3334n, 0),
    ]),
    vector("equal remainders tie-break by priority then id", 100n, [
      rule("b", "pos:rent", "percent", 3333n, 0),
      rule("a", "tax_reserve", "percent", 3333n, 0),
      rule("c", "pos:emergency", "percent", 3333n, 1),
    ]),
    vector("fixed larger than the amount gets what is left", 500n, [
      rule("fee", "platform_fee", "fixed", 1200n, 0),
      rule("tax", "tax_reserve", "percent", 2500n, 1),
    ]),
    vector("fixed first, then percent of the whole", 10000n, [
      rule("fee", "platform_fee", "fixed", 30n, 0),
      rule("tax", "tax_reserve", "percent", 1100n, 1),
      rule("pot", "pos:holiday-fund", "percent", 500n, 2),
    ]),
    vector("percent before fixed takes priority", 777n, [
      rule("tax", "tax_reserve", "percent", 5000n, 0),
      rule("fee", "platform_fee", "fixed", 500n, 1),
    ]),
    vector(
      "ten rules",
      123457n,
      Array.from({ length: 10 }, (_, i) =>
        rule(
          `r${i}`,
          TARGETS[i % TARGETS.length],
          i % 3 === 0 ? "fixed" : "percent",
          i % 3 === 0 ? BigInt(100 + i * 7) : BigInt(300 + i * 11),
          i % 4,
        ),
      ),
    ),
    vector("large amount", 10_000_000n, [
      rule("tax", "tax_reserve", "percent", 1234n, 0),
      rule("pot", "pos:emergency", "percent", 4321n, 0),
    ]),
  ];

  const next = rng(20261209);
  const int = (lo: number, hi: number) =>
    lo + Math.floor(next() * (hi - lo + 1));
  for (let n = 0; n < 190; n++) {
    const count = int(1, 10);
    let budget = 10_000;
    const rules: SplitRule[] = [];
    for (let i = 0; i < count; i++) {
      const target = TARGETS[int(0, 4)];
      const priority = int(0, 5);
      // Percent rules share one 100% budget, as the contract requires;
      // once it is spent, the rest are fixed cuts.
      const bp = next() < 0.7 ? Math.min(budget, int(1, 4000)) : 0;
      if (bp > 0) {
        budget -= bp;
        rules.push(rule(`p${i}`, target, "percent", BigInt(bp), priority));
      } else {
        rules.push(
          rule(`f${i}`, target, "fixed", BigInt(int(1, 5000)), priority),
        );
      }
    }
    const amount = BigInt(int(1, 50_000_000));
    out.push(vector(`random ${n}`, amount, rules));
  }
  return out;
}

export function splitVectorsJson(): string {
  return `${JSON.stringify({ generatedBy: "web/test/helpers/splitVectors.ts", cases: buildSplitVectors() }, null, 2)}\n`;
}

// ── refunds ────────────────────────────────────────────────────────────────

export type RefundVector = {
  name: string;
  /** What the payment was divided into, in cents, in allocation order. */
  shares: { target: string; cents: string }[];
  /** Each refund in turn: the running total before and after, and what each pot gives back. */
  steps: {
    beforeCents: string;
    totalCents: string;
    expected: { target: string; cents: string }[];
  }[];
};

export function buildRefundVectors(): RefundVector[] {
  const next = rng(20261210);
  const int = (lo: number, hi: number) =>
    lo + Math.floor(next() * (hi - lo + 1));
  const out: RefundVector[] = [];
  for (const [n, split] of buildSplitVectors().entries()) {
    const shares = split.expected.map((a) => ({
      account: a.target,
      amountMinor: BigInt(a.cents),
    }));
    const amount = BigInt(split.amountCents);
    // Three ways to give it back: in thirds, all at once, and in random bites.
    const plans: bigint[][] = [
      [amount / 3n, amount / 3n, amount - 2n * (amount / 3n)],
      [amount],
      (() => {
        const bites: bigint[] = [];
        let left = amount;
        while (left > 0n && bites.length < 5) {
          const bite = BigInt(
            int(1, Number(left > 1_000_000n ? 1_000_000n : left)),
          );
          bites.push(bite);
          left -= bite;
        }
        return bites;
      })(),
    ];
    for (const [p, plan] of plans.entries()) {
      let before = 0n;
      const steps: RefundVector["steps"] = [];
      for (const bite of plan) {
        if (bite <= 0n) continue;
        const total = before + bite;
        steps.push({
          beforeCents: before.toString(),
          totalCents: total.toString(),
          expected: reversal(shares, before, total).map((s) => ({
            target: s.account,
            cents: s.amountMinor.toString(),
          })),
        });
        before = total;
      }
      out.push({
        name: `${split.name} / plan ${p}`,
        shares: split.expected.map((a) => ({
          target: a.target,
          cents: a.cents,
        })),
        steps,
      });
    }
    if (n >= 80) break;
  }
  return out;
}

export function refundVectorsJson(): string {
  return `${JSON.stringify({ generatedBy: "web/test/helpers/splitVectors.ts", cases: buildRefundVectors() }, null, 2)}\n`;
}
