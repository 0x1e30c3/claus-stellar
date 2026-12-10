//! A line-for-line port of `web/src/features/split/evaluate.ts`, in whole
//! cents. The two must give the same answer for the same input — the
//! vectors in `contracts/test-vectors/split.json` are generated from the
//! TypeScript and checked here, so neither can change alone.
//!
//! One deliberate difference: `evaluate.ts` sorts the rules with
//! `byPriority` (priority, then id). Comparing ids as strings is awkward on
//! chain, so the caller hands the rules over **already sorted** that way and
//! this code uses their order — which is the same order, so the same answer.

use soroban_sdk::{Env, Vec};

use crate::types::{Allocation, RuleKind, Rule, Target};

pub const BASIS_POINTS: i128 = 10_000;
pub const MAX_RULES: u32 = 10;

/// `percentShares`: the percent group, settled by largest remainder.
/// Returns one share per rule in `rules` (zero for fixed rules).
fn percent_shares(cents: i128, rules: &Vec<Rule>) -> [i128; MAX_RULES as usize] {
    let mut shares = [0i128; MAX_RULES as usize];
    let mut remainders = [0i128; MAX_RULES as usize];
    let mut is_percent = [false; MAX_RULES as usize];

    // const totalBp = rules.reduce((sum, rule) => sum + rule.value, 0n);
    let mut total_bp: i128 = 0;
    for (i, rule) in rules.iter().enumerate() {
        if rule.kind == RuleKind::Percent {
            is_percent[i] = true;
            total_bp += rule.value;
        }
    }
    if total_bp == 0 {
        return shares;
    }

    // const exact = (amountMinor * totalBp) / BASIS_POINTS;
    // return exact > amountMinor ? amountMinor : exact;
    let exact = cents * total_bp / BASIS_POINTS;
    let group_target = if exact > cents { cents } else { exact };

    // floor and remainder for each percent rule
    let mut given: i128 = 0;
    for (i, rule) in rules.iter().enumerate() {
        if !is_percent[i] {
            continue;
        }
        shares[i] = cents * rule.value / BASIS_POINTS;
        remainders[i] = cents * rule.value % BASIS_POINTS;
        given += shares[i];
    }

    // The units the flooring dropped go to the biggest remainders; ties go
    // to the rule earlier in the (already byPriority-sorted) list. Each rule
    // gets at most one extra unit, exactly like the single pass over the
    // sorted queue in evaluate.ts.
    let mut bumped = [false; MAX_RULES as usize];
    let n = rules.len() as usize;
    while given < group_target {
        let mut best: Option<usize> = None;
        for i in 0..n {
            if !is_percent[i] || bumped[i] {
                continue;
            }
            match best {
                None => best = Some(i),
                Some(b) if remainders[i] > remainders[b] => best = Some(i),
                _ => {}
            }
        }
        match best {
            Some(b) => {
                bumped[b] = true;
                shares[b] += 1;
                given += 1;
            }
            None => break,
        }
    }
    shares
}

/// `evaluateSplit`: divides `cents` between the rules in order and gives
/// what is left to Payable. Nothing is created or lost.
pub fn evaluate(env: &Env, cents: i128, rules: &Vec<Rule>) -> Vec<Allocation> {
    let shares = percent_shares(cents, rules);
    let mut allocations: Vec<Allocation> = Vec::new(env);
    let mut left = cents;
    for (i, rule) in rules.iter().enumerate() {
        // if (left === 0n) break;
        if left == 0 {
            break;
        }
        // const wanted = rule.kind === "percent" ? shares.get(rule.id) : rule.value;
        let wanted = match rule.kind {
            RuleKind::Percent => shares[i],
            RuleKind::Fixed => rule.value,
        };
        // const given = wanted > left ? left : wanted;
        let given = if wanted > left { left } else { wanted };
        // if (given <= 0n) continue;
        if given <= 0 {
            continue;
        }
        allocations.push_back(Allocation {
            target: rule.target.clone(),
            amount: given,
        });
        left -= given;
    }
    // if (left > 0n) allocations.push({ ..remainder.. });
    if left > 0 {
        allocations.push_back(Allocation {
            target: Target::Payable,
            amount: left,
        });
    }
    allocations
}
