// Grow, per pot: which part of the one Blend position belongs to which
// savings pot, what may be taken back, and what is worth warning about.
// Pure, and the whole of those rules; blend.service.ts only fetches.
//
// Blend holds one position per address. Claus lets the owner set parts of it
// aside for a pot ("my emergency fund is growing"), and tracks those parts in
// bTokens, the pool's own share unit: a supply for a pot adds the bTokens the
// pool minted for it, a withdrawal for the pot removes the bTokens the pool
// burned. A pot's worth is then its bTokens at today's b_rate, exactly, with
// no apportioning by guesswork.
//
// A pot's lock on the contract cannot reach into Blend: the position is the
// owner's, and Blend will pay it to them whenever they ask it directly. What
// Claus can do is refuse to *build* that withdrawal while the pot's lock
// holds, and say plainly that this is a promise its screens keep, not one
// the chain enforces. That is the `commitment` below.

import { type GrowKind, positionValue } from "./blend";
import { type ChainVault, vaultOpen } from "./vault";

export type TaggedMove = {
  kind: GrowKind;
  pot: string | null;
  units: bigint;
  bTokens: bigint;
};

export type PotShare = {
  pot: string;
  bTokens: bigint;
  /** What went in for this pot less what came out, in base units. */
  principalUnits: bigint;
};

export type Split = {
  pots: PotShare[];
  looseBTokens: bigint;
  loosePrincipalUnits: bigint;
  /**
   * True when the position holds fewer bTokens than Claus set aside: money
   * was taken out of Blend directly, outside Claus. Each pot's share is then
   * scaled down in proportion, and the screen says why.
   */
  drifted: boolean;
};

const pos = (n: bigint) => (n > 0n ? n : 0n);

/** Splits the position (`positionBTokens`, read from the pool) by pot. */
export function splitByPot(
  moves: readonly TaggedMove[],
  positionBTokens: bigint,
): Split {
  const pots = new Map<string, PotShare>();
  let loosePrincipal = 0n;
  for (const m of moves) {
    const sign = m.kind === "supply" ? 1n : -1n;
    if (!m.pot) {
      loosePrincipal += sign * m.units;
      continue;
    }
    const share = pots.get(m.pot) ?? {
      pot: m.pot,
      bTokens: 0n,
      principalUnits: 0n,
    };
    share.bTokens = pos(share.bTokens + sign * m.bTokens);
    share.principalUnits += sign * m.units;
    pots.set(m.pot, share);
  }
  const list = [...pots.values()].filter(
    (p) => p.bTokens > 0n || p.principalUnits !== 0n,
  );
  const tagged = list.reduce((sum, p) => sum + p.bTokens, 0n);
  if (tagged > positionBTokens) {
    return {
      pots: list.map((p) => ({
        ...p,
        bTokens: tagged === 0n ? 0n : (p.bTokens * positionBTokens) / tagged,
      })),
      looseBTokens: 0n,
      loosePrincipalUnits: loosePrincipal,
      drifted: true,
    };
  }
  return {
    pots: list,
    looseBTokens: positionBTokens - tagged,
    loosePrincipalUnits: loosePrincipal,
    drifted: false,
  };
}

/**
 * Whether Claus will build a withdrawal of a pot's Grow money now: the same
 * rule as the contract's lock (the date has passed, or the goal is met), with
 * the goal counted over *both* halves of the pot, what the contract holds and
 * what is growing, since together they are the savings the goal was about.
 */
export function commitmentOpen(
  vault: ChainVault | null,
  chainUnits: bigint,
  growUnits: bigint,
  now: bigint,
): boolean {
  return vaultOpen(vault, chainUnits + growUnits, now);
}

/** Held toward a goal, in basis points, capped at 100%. */
export function progressBps(heldUnits: bigint, goalUnits: bigint): number {
  if (goalUnits <= 0n) return 0;
  const bps = (heldUnits * 10_000n) / goalUnits;
  return Number(bps > 10_000n ? 10_000n : bps);
}

/** i128::MAX: Blend pays out the whole position when asked for more. */
export const EVERYTHING = (1n << 127n) - 1n;

export type Allowance =
  | { ok: true; maxUnits: bigint; all: bigint }
  | { ok: false; reason: string };

/**
 * How much of the position one withdrawal may take, and what "all of it"
 * means. A pot gives only its own share, and nothing while its commitment
 * holds. Loose money gives only what is not set aside, so taking "all" of
 * it cannot quietly empty a pot; when nothing is set aside, "all" is the
 * pool's own everything, which also sweeps the dust of rounding.
 */
export function allowance(input: {
  pot: string | null;
  split: Split;
  bRate: bigint;
  /** Whether the pot's commitment is open; ignored for loose money. */
  open: boolean;
  until?: string | null;
}): Allowance {
  const { pot, split, bRate } = input;
  if (pot) {
    const share = split.pots.find((p) => p.pot === pot);
    if (!share || share.bTokens === 0n)
      return { ok: false, reason: "Nothing is growing for that pot." };
    if (!input.open)
      return {
        ok: false,
        reason: `This pot is locked${input.until ? ` until ${input.until}` : ""}, and Claus keeps that promise for its Grow money too. Blend itself would pay it out, because the position is yours; Claus will not build that withdrawal for you.`,
      };
    const worth = positionValue(share.bTokens, bRate);
    return { ok: true, maxUnits: worth, all: worth };
  }
  const loose = positionValue(split.looseBTokens, bRate);
  if (split.pots.every((p) => p.bTokens === 0n))
    return { ok: true, maxUnits: EVERYTHING, all: EVERYTHING };
  if (loose === 0n)
    return {
      ok: false,
      reason:
        "Everything growing is set aside for a pot. Take it back from that pot.",
    };
  return { ok: true, maxUnits: loose, all: loose };
}

// ── watching ──────────────────────────────────────────────────────────────

/** Utilisation, in basis points, at which Blend's rate curve turns steep. */
export const CROWDED_BPS = 9_500;

export type Warning =
  | {
      kind: "liquidity";
      /** What the pool could pay out to this owner right now. */
      withdrawableUnits: bigint;
      valueUnits: bigint;
    }
  | { kind: "crowded"; utilizationBps: number };

/**
 * What is worth telling an owner about their position: the pool cannot pay
 * all of it out right now (more is lent than is left), or the pool is so
 * nearly fully lent that it soon may not. Nothing about the rate going down;
 * a lower rate is the market, not a hazard.
 */
export function warnings(input: {
  valueUnits: bigint;
  availableUnits: bigint;
  utilizationBps: number;
}): Warning[] {
  if (input.valueUnits === 0n) return [];
  const out: Warning[] = [];
  if (input.availableUnits < input.valueUnits)
    out.push({
      kind: "liquidity",
      withdrawableUnits: pos(input.availableUnits),
      valueUnits: input.valueUnits,
    });
  else if (input.utilizationBps >= CROWDED_BPS)
    out.push({ kind: "crowded", utilizationBps: input.utilizationBps });
  return out;
}
