// The split rules as claus_router stores them. Pure: shared by the server
// (which builds the `set_rules` call) and the dashboard (which previews it).
//
// The contract keeps the rules in the order it is given and uses that order
// to break ties, where `evaluate.ts` sorts by `byPriority` (priority, then
// id). So the list is sorted here, with the same function, before it goes
// on chain — and the two give the same answer.

import { BASIS_POINTS, byPriority, type SplitRule } from "../split/evaluate";

/** A target as the contract's enum, in `scValToNative` form. */
export type ChainTarget =
  | ["Tax"]
  | ["Platform"]
  | ["Payable"]
  | ["Pot", string];

export type ChainRule = {
  id: string;
  target: ChainTarget;
  kind: "Percent" | "Fixed";
  /** Basis points for a percent, cents for a fixed cut. */
  value: bigint;
  priority: number;
};

export const MAX_CHAIN_RULES = 10;
const POT = /^[a-z0-9][a-z0-9-]{0,40}$/;

export class ChainRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainRuleError";
  }
}

/** `tax_reserve` → `["Tax"]`, `pos:rent` → `["Pot","rent"]`. */
export function toChainTarget(target: string): ChainTarget {
  if (target === "tax_reserve") return ["Tax"];
  if (target === "platform_fee") return ["Platform"];
  if (target === "merchant_payable") return ["Payable"];
  if (target.startsWith("pos:")) {
    const slug = target.slice(4);
    if (!POT.test(slug))
      throw new ChainRuleError(
        `"${slug}" is not a pot name the contract accepts.`,
      );
    return ["Pot", slug];
  }
  throw new ChainRuleError(`"${target}" is not somewhere money can go.`);
}

/** The inverse, as the ledger's target string. Throws on a shape we never write. */
export function fromChainTarget(value: unknown): string {
  if (!Array.isArray(value) || typeof value[0] !== "string")
    throw new ChainRuleError("A target from the chain had an unknown shape.");
  const [tag, name] = value as [string, unknown];
  if (tag === "Tax" && value.length === 1) return "tax_reserve";
  if (tag === "Platform" && value.length === 1) return "platform_fee";
  if (tag === "Payable" && value.length === 1) return "merchant_payable";
  if (
    tag === "Pot" &&
    value.length === 2 &&
    typeof name === "string" &&
    POT.test(name)
  )
    return `pos:${name}`;
  throw new ChainRuleError(
    `The chain named a target we do not know: ${String(tag)}.`,
  );
}

/**
 * The owner's rules, shaped and ordered for `set_rules`, with every check
 * the contract makes repeated here so the owner hears it as a sentence
 * before signing anything.
 */
export function toChainRules(rules: SplitRule[]): ChainRule[] {
  if (rules.length > MAX_CHAIN_RULES)
    throw new ChainRuleError(
      `The Stellar rail takes at most ${MAX_CHAIN_RULES} rules; you have ${rules.length}.`,
    );
  const sorted = [...rules].sort(byPriority);
  const ids = new Set<string>();
  let percent = 0n;
  const out = sorted.map((rule) => {
    if (rule.target === "merchant_payable")
      throw new ChainRuleError(
        `"${rule.name}" sends money to what is yours, which is already where the remainder goes.`,
      );
    if (rule.value <= 0n)
      throw new ChainRuleError(`"${rule.name}" has to take more than nothing.`);
    if (ids.has(rule.id)) throw new ChainRuleError("Two rules share an id.");
    ids.add(rule.id);
    if (rule.kind === "percent") percent += rule.value;
    return {
      id: rule.id,
      target: toChainTarget(rule.target),
      kind: rule.kind === "percent" ? "Percent" : "Fixed",
      value: rule.value,
      priority: rule.priority,
    } satisfies ChainRule;
  });
  if (percent > BASIS_POINTS)
    throw new ChainRuleError(
      "Your percentages add up to more than 100%, which the contract refuses.",
    );
  return out;
}

/**
 * A rule as `scValToNative` hands one back from the `rules` view. Bigints
 * stay bigints; only the shape is checked.
 */
export function readChainRule(value: unknown): ChainRule {
  const v = value as Record<string, unknown>;
  if (
    !v ||
    typeof v.id !== "string" ||
    (v.kind as unknown[])?.[0] === undefined ||
    typeof v.value !== "bigint" ||
    typeof v.priority !== "number"
  )
    throw new ChainRuleError("A rule from the chain had an unknown shape.");
  const kind = (v.kind as string[])[0];
  if (kind !== "Percent" && kind !== "Fixed")
    throw new ChainRuleError("A rule from the chain had an unknown kind.");
  fromChainTarget(v.target);
  return {
    id: v.id,
    target: v.target as ChainTarget,
    kind,
    value: v.value,
    priority: v.priority,
  };
}
