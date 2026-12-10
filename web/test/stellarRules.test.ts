import { describe, expect, it } from "vitest";
import { byPriority, type SplitRule } from "../src/features/split/evaluate";
import {
  ChainRuleError,
  fromChainTarget,
  readChainRule,
  toChainRules,
  toChainTarget,
} from "../src/features/stellar/rules";

const rule = (over: Partial<SplitRule>): SplitRule => ({
  id: "r1",
  name: "Tax",
  target: "tax_reserve",
  kind: "percent",
  value: 2000n,
  priority: 0,
  ...over,
});

describe("rules on chain", () => {
  it("map every ledger target to the contract's enum and back", () => {
    for (const [ledger, chain] of [
      ["tax_reserve", ["Tax"]],
      ["platform_fee", ["Platform"]],
      ["merchant_payable", ["Payable"]],
      ["pos:holiday-fund", ["Pot", "holiday-fund"]],
    ] as const) {
      expect(toChainTarget(ledger)).toEqual(chain);
      expect(fromChainTarget(chain)).toBe(ledger);
    }
  });

  it("refuse targets and pot names the contract would refuse", () => {
    expect(() => toChainTarget("pos:Rent")).toThrow(ChainRuleError);
    expect(() => toChainTarget("pos:-rent")).toThrow(ChainRuleError);
    expect(() => toChainTarget("somewhere")).toThrow(
      /not somewhere money can go/,
    );
    expect(() => fromChainTarget(["Pot"])).toThrow(ChainRuleError);
    expect(() => fromChainTarget(["Vault", "x"])).toThrow(ChainRuleError);
    expect(() => fromChainTarget("Tax")).toThrow(ChainRuleError);
  });

  it("are sorted with byPriority, which is also the contract's tie-break order", () => {
    const rules = [
      rule({ id: "b", priority: 1 }),
      rule({ id: "c", priority: 0, target: "pos:rent" }),
      rule({ id: "a", priority: 1, target: "pos:fun" }),
    ];
    const chain = toChainRules(rules);
    expect(chain.map((r) => r.id)).toEqual(
      [...rules].sort(byPriority).map((r) => r.id),
    );
    expect(chain.map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(chain[0]).toEqual({
      id: "c",
      target: ["Pot", "rent"],
      kind: "Percent",
      value: 2000n,
      priority: 0,
    });
  });

  it("say why, as a sentence, before anyone signs", () => {
    expect(() =>
      toChainRules([
        rule({ id: "a", value: 6000n }),
        rule({ id: "b", value: 4001n }),
      ]),
    ).toThrow(/more than 100%/);
    expect(() => toChainRules([rule({ target: "merchant_payable" })])).toThrow(
      /already where the remainder goes/,
    );
    expect(() => toChainRules([rule({ value: 0n })])).toThrow(
      /more than nothing/,
    );
    expect(() =>
      toChainRules(
        Array.from({ length: 11 }, (_, i) => rule({ id: `r${i}`, value: 1n })),
      ),
    ).toThrow(/at most 10/);
  });

  it("read the rules view's native shape back", () => {
    expect(
      readChainRule({
        id: "tax",
        kind: ["Percent"],
        priority: 0,
        target: ["Tax"],
        value: 2000n,
      }),
    ).toEqual({
      id: "tax",
      kind: "Percent",
      priority: 0,
      target: ["Tax"],
      value: 2000n,
    });
    expect(() => readChainRule({ id: "x" })).toThrow(ChainRuleError);
  });
});
