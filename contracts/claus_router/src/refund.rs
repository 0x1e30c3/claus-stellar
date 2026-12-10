//! A port of `web/src/features/refunds/reverse.ts`, in whole cents. A refund
//! comes back out of the pots the payment went into, in the same proportions,
//! and is worked out as the difference between two whole-amount allocations
//! so that three refunds of a third add up to the payment exactly. The
//! vectors in `contracts/test-vectors/refund.json` come from the TypeScript.

use soroban_sdk::{Env, Vec};

use crate::types::Allocation;

const MAX_SHARES: usize = 16;

/// `allocate`: `amount` across the shares in proportion, by largest remainder.
fn allocate(amount: i128, shares: &Vec<Allocation>) -> [i128; MAX_SHARES] {
    let mut out = [0i128; MAX_SHARES];
    let n = shares.len() as usize;
    let total: i128 = shares.iter().map(|s| s.amount).sum();
    if total <= 0 || amount <= 0 {
        return out;
    }
    if amount >= total {
        for (i, s) in shares.iter().enumerate() {
            out[i] = s.amount;
        }
        return out;
    }
    let mut remainders = [0i128; MAX_SHARES];
    let mut given: i128 = 0;
    for (i, s) in shares.iter().enumerate() {
        out[i] = amount * s.amount / total;
        remainders[i] = amount * s.amount % total;
        given += out[i];
    }
    // The units flooring dropped go to the shares cut by the most; ties to
    // the earlier share (`a.index - b.index`).
    let mut left = amount - given;
    let mut bumped = [false; MAX_SHARES];
    while left > 0 {
        let mut best: Option<usize> = None;
        for i in 0..n {
            if bumped[i] {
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
                out[b] += 1;
                left -= 1;
            }
            None => break,
        }
    }
    out
}

/// `reversal`: what to take back from each share when the total refunded
/// grows from `before` to `total`. Shares that come out at zero are left out.
pub fn reversal(env: &Env, shares: &Vec<Allocation>, before: i128, total: i128) -> Vec<Allocation> {
    let n = shares.len() as usize;
    let b = allocate(before, shares);
    let a = allocate(total, shares);
    let mut step = [0i128; MAX_SHARES];
    for i in 0..n {
        step[i] = a[i] - b[i];
    }
    // Largest-remainder is not strictly monotonic: clamp a negative step and
    // take the difference from the largest positive one.
    let mut owed: i128 = 0;
    for s in step.iter_mut().take(n) {
        if *s < 0 {
            owed -= *s;
            *s = 0;
        }
    }
    while owed > 0 {
        let mut biggest: Option<usize> = None;
        for i in 0..n {
            if step[i] > 0 && biggest.map_or(true, |j| step[i] > step[j]) {
                biggest = Some(i);
            }
        }
        let Some(j) = biggest else { break };
        let take = if step[j] < owed { step[j] } else { owed };
        step[j] -= take;
        owed -= take;
    }
    let mut out = Vec::new(env);
    for (i, s) in shares.iter().enumerate() {
        if step[i] > 0 {
            out.push_back(Allocation {
                target: s.target,
                amount: step[i],
            });
        }
    }
    out
}
