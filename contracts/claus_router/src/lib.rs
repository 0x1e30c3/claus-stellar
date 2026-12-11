#![no_std]
//! claus_router — the Stellar rail's one contract.
//!
//! A payer sends USDC here with `pay`; the contract divides it on arrival
//! by the merchant's own rules into a tax reserve, savings pots, the
//! platform's fee and what is the merchant's to withdraw. Each share is a
//! balance inside the contract, and the token's own balance of this contract
//! is always the sum of them.
//!
//! Units: amounts are USDC base units (7 decimals). Claus invoices are in
//! cents, so `pay` only accepts whole cents (`UNIT` = 100 000 base units)
//! and the split is worked out in cents — which makes it give exactly the
//! numbers `evaluate.ts` gives, and lets the ledger mirror it with no
//! rounding gap.

mod events;
mod refund;
mod split;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contractimpl, token, Address, BytesN, ContractExecutable, Env, String, Vec,
};

pub use events::{
    Deposited, Paid, PlatformWithdrawn, Refunded, RulesSet, Sent, VaultSet, Withdrawn,
};
pub use split::{BASIS_POINTS, MAX_RULES};
pub use types::{Allocation, DataKey, Error, PaidRecord, Rule, RuleKind, Target, Vault};

/// Base units per cent: USDC has 7 decimals, a cent is 2.
pub const UNIT: i128 = 100_000;
/// Longest payment id accepted (Claus ids are short base62 strings).
pub const MAX_PAYMENT_ID: u32 = 64;
/// Longest rule id accepted.
pub const MAX_RULE_ID: u32 = 64;
/// Longest pot name: `^[a-z0-9][a-z0-9-]{0,40}$`.
pub const MAX_POT_NAME: u32 = 41;

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_TO: u32 = 90 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;

#[contract]
pub struct ClausRouter;

// ── storage helpers ────────────────────────────────────────────────────────

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}

fn read_i128(env: &Env, key: &DataKey) -> i128 {
    let store = env.storage().persistent();
    match store.get::<DataKey, i128>(key) {
        Some(v) => {
            store.extend_ttl(key, BUMP_THRESHOLD, BUMP_TO);
            v
        }
        None => 0,
    }
}

fn write_i128(env: &Env, key: &DataKey, value: i128) {
    let store = env.storage().persistent();
    store.set(key, &value);
    store.extend_ttl(key, BUMP_THRESHOLD, BUMP_TO);
}

fn token_client(env: &Env) -> token::TokenClient<'_> {
    let token: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    token::TokenClient::new(env, &token)
}

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

fn balance_key(merchant: &Address, target: &Target) -> DataKey {
    match target {
        Target::Platform => DataKey::Platform,
        _ => DataKey::Balance(merchant.clone(), target.clone()),
    }
}

fn stored_rules(env: &Env, merchant: &Address) -> Vec<Rule> {
    let key = DataKey::Rules(merchant.clone());
    let store = env.storage().persistent();
    match store.get::<DataKey, Vec<Rule>>(&key) {
        Some(rules) => {
            store.extend_ttl(&key, BUMP_THRESHOLD, BUMP_TO);
            rules
        }
        None => Vec::new(env),
    }
}

// ── validation ─────────────────────────────────────────────────────────────

/// `^[a-z0-9][a-z0-9-]{0,40}$`, the same pattern `accountFor` enforces.
/// Whether a pot may give money out now: it has no vault, the ledger time
/// has reached `lock_until`, or it holds at least a goal above zero. The one
/// answer `withdraw` and `set_vault` both ask, so they cannot disagree about
/// whether a pot is locked.
fn vault_open(env: &Env, merchant: &Address, pot: &String, held: i128) -> bool {
    let key = DataKey::Vault(merchant.clone(), pot.clone());
    match env.storage().persistent().get::<DataKey, Vault>(&key) {
        None => true,
        Some(vault) => {
            let by_time = env.ledger().timestamp() >= vault.lock_until;
            let by_goal = vault.goal > 0 && held >= vault.goal;
            by_time || by_goal
        }
    }
}

/// Whether `new` opens no sooner than `old` by either road. A goal of 0
/// means there is no goal road at all, so dropping a goal tightens and
/// adding one where there was none loosens.
fn tighter(old: &Vault, new: &Vault) -> bool {
    new.lock_until >= old.lock_until && (new.goal == 0 || (old.goal > 0 && new.goal >= old.goal))
}

fn valid_pot_name(name: &String) -> bool {
    let len = name.len();
    if len == 0 || len > MAX_POT_NAME {
        return false;
    }
    let mut buf = [0u8; MAX_POT_NAME as usize];
    let bytes = &mut buf[..len as usize];
    name.copy_into_slice(bytes);
    for (i, b) in bytes.iter().enumerate() {
        let ok = b.is_ascii_lowercase() || b.is_ascii_digit() || (i > 0 && *b == b'-');
        if !ok {
            return false;
        }
    }
    true
}

fn validate_rules(rules: &Vec<Rule>) -> Result<(), Error> {
    if rules.len() > MAX_RULES {
        return Err(Error::TooManyRules);
    }
    let mut percent_total: i128 = 0;
    let mut last_priority: Option<u32> = None;
    for (i, rule) in rules.iter().enumerate() {
        if rule.value <= 0 || rule.id.len() == 0 || rule.id.len() > MAX_RULE_ID {
            return Err(Error::BadRule);
        }
        // Rule ids key the shares in evaluate.ts; a duplicate would collide there.
        for other in rules.iter().skip(i + 1) {
            if other.id == rule.id {
                return Err(Error::BadRule);
            }
        }
        match &rule.target {
            Target::Payable => return Err(Error::PayableIsRemainder),
            Target::Pot(name) if !valid_pot_name(name) => return Err(Error::BadPotName),
            _ => {}
        }
        if rule.kind == RuleKind::Percent {
            percent_total += rule.value;
        }
        if let Some(p) = last_priority {
            if rule.priority < p {
                return Err(Error::PriorityOrder);
            }
        }
        last_priority = Some(rule.priority);
    }
    if percent_total > BASIS_POINTS {
        return Err(Error::PercentOver100);
    }
    Ok(())
}

// ── the contract ───────────────────────────────────────────────────────────

#[contractimpl]
impl ClausRouter {
    /// `token` is the USDC Stellar Asset Contract; `admin` may take the
    /// platform's share out and upgrade the code.
    pub fn __constructor(env: Env, admin: Address, token: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Token, &token);
        bump_instance(&env);
    }

    /// Sets the merchant's rules, sorted the way `byPriority` sorts them.
    /// The first call turns the rail on for this merchant; the signature it
    /// needs is the proof the merchant holds the address.
    pub fn set_rules(env: Env, merchant: Address, rules: Vec<Rule>) -> Result<(), Error> {
        merchant.require_auth();
        validate_rules(&rules)?;
        let key = DataKey::Rules(merchant.clone());
        let store = env.storage().persistent();
        store.set(&key, &rules);
        store.extend_ttl(&key, BUMP_THRESHOLD, BUMP_TO);
        bump_instance(&env);
        RulesSet {
            merchant,
            count: rules.len(),
        }
        .publish(&env);
        Ok(())
    }

    /// The merchant's rules. Empty means the rail is not on for them.
    pub fn rules(env: Env, merchant: Address) -> Vec<Rule> {
        stored_rules(&env, &merchant)
    }

    /// Takes `amount` of USDC from the payer and divides it by the
    /// merchant's rules. `payment_id` is Claus's id for this attempt and can
    /// be paid once, so the same invoice attempt cannot be charged twice.
    pub fn pay(
        env: Env,
        payer: Address,
        merchant: Address,
        payment_id: String,
        amount: i128,
    ) -> Result<Vec<Allocation>, Error> {
        payer.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount % UNIT != 0 {
            return Err(Error::NotWholeCents);
        }
        if payment_id.len() == 0 || payment_id.len() > MAX_PAYMENT_ID {
            return Err(Error::BadPaymentId);
        }
        let paid_key = DataKey::Paid(payment_id.clone());
        if env.storage().persistent().has(&paid_key) {
            return Err(Error::AlreadyPaid);
        }
        let rules = stored_rules(&env, &merchant);
        if rules.is_empty() {
            return Err(Error::NotActivated);
        }

        token_client(&env).transfer(&payer, &env.current_contract_address(), &amount);

        let cents = split::evaluate(&env, amount / UNIT, &rules);
        let mut allocations: Vec<Allocation> = Vec::new(&env);
        for share in cents.iter() {
            let units = share.amount * UNIT;
            let key = balance_key(&merchant, &share.target);
            write_i128(&env, &key, read_i128(&env, &key) + units);
            allocations.push_back(Allocation {
                target: share.target,
                amount: units,
            });
        }

        let record = PaidRecord {
            merchant: merchant.clone(),
            payer: payer.clone(),
            amount,
            allocations: allocations.clone(),
            ledger: env.ledger().sequence(),
        };
        let store = env.storage().persistent();
        store.set(&paid_key, &record);
        store.extend_ttl(&paid_key, BUMP_THRESHOLD, BUMP_TO);
        bump_instance(&env);

        Paid {
            payment_id,
            merchant,
            payer,
            amount,
            allocations: allocations.clone(),
        }
        .publish(&env);
        Ok(allocations)
    }

    /// Puts `amount` from `from` straight into one of the merchant's
    /// balances: what is theirs, the tax reserve, or a pot their rules name.
    /// Anyone may deposit, since adding to someone's savings takes nothing
    /// from them; only `from` signs. Not split, because a top-up is not a
    /// sale, and whole cents only, so the books mirror it exactly.
    pub fn deposit(
        env: Env,
        from: Address,
        merchant: Address,
        target: Target,
        amount: i128,
    ) -> Result<(), Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount % UNIT != 0 {
            return Err(Error::NotWholeCents);
        }
        let rules = stored_rules(&env, &merchant);
        if rules.is_empty() {
            return Err(Error::NotActivated);
        }
        let known = match &target {
            Target::Platform => false,
            Target::Payable | Target::Tax => true,
            Target::Pot(_) => rules.iter().any(|r| r.target == target),
        };
        if !known {
            return Err(Error::UnknownTarget);
        }
        token_client(&env).transfer(&from, &env.current_contract_address(), &amount);
        let key = balance_key(&merchant, &target);
        write_i128(&env, &key, read_i128(&env, &key) + amount);
        bump_instance(&env);
        Deposited {
            merchant,
            from,
            target,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Moves `amount` out of one of the merchant's balances to `to`. A pot
    /// with a vault only opens once its date or its goal is reached — the
    /// contract enforces that, not the screen.
    pub fn withdraw(
        env: Env,
        merchant: Address,
        target: Target,
        to: Address,
        amount: i128,
    ) -> Result<(), Error> {
        merchant.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if target == Target::Platform {
            return Err(Error::NotYours);
        }
        let key = balance_key(&merchant, &target);
        let held = read_i128(&env, &key);
        if amount > held {
            return Err(Error::Insufficient);
        }
        if let Target::Pot(name) = &target {
            if !vault_open(&env, &merchant, name, held) {
                return Err(Error::Locked);
            }
        }
        write_i128(&env, &key, held - amount);
        token_client(&env).transfer(&env.current_contract_address(), &to, &amount);
        Withdrawn {
            merchant,
            target,
            to,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Moves `amount` from one of the merchant's balances into what is
    /// `to`'s to withdraw, without the money leaving the contract: one
    /// signature, no token transfer, and the recipient's books see it the
    /// moment it lands. The same rules as `withdraw` guard the sender's side
    /// (a locked pot stays locked); the recipient must have turned the rail
    /// on, so a balance is never credited to an address nobody can withdraw.
    pub fn send(
        env: Env,
        merchant: Address,
        target: Target,
        to: Address,
        amount: i128,
    ) -> Result<(), Error> {
        merchant.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount % UNIT != 0 {
            return Err(Error::NotWholeCents);
        }
        if target == Target::Platform {
            return Err(Error::NotYours);
        }
        if to == merchant {
            return Err(Error::SameMerchant);
        }
        if stored_rules(&env, &to).is_empty() {
            return Err(Error::NotActivated);
        }
        let key = balance_key(&merchant, &target);
        let held = read_i128(&env, &key);
        if amount > held {
            return Err(Error::Insufficient);
        }
        if let Target::Pot(name) = &target {
            if !vault_open(&env, &merchant, name, held) {
                return Err(Error::Locked);
            }
        }
        write_i128(&env, &key, held - amount);
        let theirs = balance_key(&to, &Target::Payable);
        write_i128(&env, &theirs, read_i128(&env, &theirs) + amount);
        bump_instance(&env);
        Sent {
            merchant,
            to,
            target,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Gives `amount` of a payment back to the payer who made it, taken out
    /// of the pots the payment went into in the same proportions (the
    /// arithmetic of `features/refunds/reverse.ts`). Refunds accumulate per
    /// payment and can never add up to more than it brought in. A pot that
    /// has already been emptied cannot give back what it no longer holds, so
    /// the refund fails rather than taking it from somewhere else.
    pub fn refund(
        env: Env,
        merchant: Address,
        payment_id: String,
        amount: i128,
    ) -> Result<Vec<Allocation>, Error> {
        merchant.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount % UNIT != 0 {
            return Err(Error::NotWholeCents);
        }
        let record: PaidRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Paid(payment_id.clone()))
            .ok_or(Error::UnknownPayment)?;
        if record.merchant != merchant {
            return Err(Error::WrongMerchant);
        }
        let refunded_key = DataKey::Refunded(payment_id.clone());
        let before = read_i128(&env, &refunded_key);
        let total = before + amount;
        if total > record.amount {
            return Err(Error::RefundTooLarge);
        }

        // Work in cents, like the split, then scale back.
        let mut shares: Vec<Allocation> = Vec::new(&env);
        for a in record.allocations.iter() {
            shares.push_back(Allocation {
                target: a.target,
                amount: a.amount / UNIT,
            });
        }
        let steps = refund::reversal(&env, &shares, before / UNIT, total / UNIT);
        let mut allocations: Vec<Allocation> = Vec::new(&env);
        for step in steps.iter() {
            let units = step.amount * UNIT;
            let key = balance_key(&merchant, &step.target);
            let held = read_i128(&env, &key);
            if units > held {
                return Err(Error::Insufficient);
            }
            write_i128(&env, &key, held - units);
            allocations.push_back(Allocation {
                target: step.target,
                amount: units,
            });
        }
        write_i128(&env, &refunded_key, total);
        token_client(&env).transfer(&env.current_contract_address(), &record.payer, &amount);
        Refunded {
            payment_id,
            merchant,
            to: record.payer,
            amount,
            allocations: allocations.clone(),
        }
        .publish(&env);
        Ok(allocations)
    }

    /// How much of a payment has been refunded so far (base units).
    pub fn refunded(env: Env, payment_id: String) -> i128 {
        read_i128(&env, &DataKey::Refunded(payment_id))
    }

    /// Locks a savings pot until a time (unix seconds) or a goal (base
    /// units, 0 for none). While the pot is still locked the new lock may
    /// only be stricter (`tighter`): a commitment the owner could undo with
    /// one more signature would not be a commitment. Once the pot has
    /// opened, by date or by goal, any new lock is accepted, including
    /// `(0, 0)`, which leaves it open.
    pub fn set_vault(
        env: Env,
        merchant: Address,
        pot: String,
        lock_until: u64,
        goal: i128,
    ) -> Result<(), Error> {
        merchant.require_auth();
        if !valid_pot_name(&pot) {
            return Err(Error::BadPotName);
        }
        if goal < 0 {
            return Err(Error::BadAmount);
        }
        let key = DataKey::Vault(merchant.clone(), pot.clone());
        let store = env.storage().persistent();
        let new = Vault { lock_until, goal };
        if let Some(old) = store.get::<DataKey, Vault>(&key) {
            let held = read_i128(&env, &balance_key(&merchant, &Target::Pot(pot.clone())));
            if !vault_open(&env, &merchant, &pot, held) && !tighter(&old, &new) {
                return Err(Error::Loosened);
            }
        }
        store.set(&key, &new);
        store.extend_ttl(&key, BUMP_THRESHOLD, BUMP_TO);
        VaultSet {
            merchant,
            pot,
            lock_until,
            goal,
        }
        .publish(&env);
        Ok(())
    }

    pub fn vault(env: Env, merchant: Address, pot: String) -> Option<Vault> {
        env.storage()
            .persistent()
            .get(&DataKey::Vault(merchant, pot))
    }

    /// The platform's share, taken out by the admin.
    pub fn platform_withdraw(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        admin(&env).require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let held = read_i128(&env, &DataKey::Platform);
        if amount > held {
            return Err(Error::Insufficient);
        }
        write_i128(&env, &DataKey::Platform, held - amount);
        token_client(&env).transfer(&env.current_contract_address(), &to, &amount);
        PlatformWithdrawn { to, amount }.publish(&env);
        Ok(())
    }

    pub fn balance(env: Env, merchant: Address, target: Target) -> i128 {
        read_i128(&env, &balance_key(&merchant, &target))
    }

    /// Tax, Payable and every pot the current rules name, in that order.
    pub fn balances(env: Env, merchant: Address) -> Vec<Allocation> {
        let mut out: Vec<Allocation> = Vec::new(&env);
        for target in [Target::Tax, Target::Payable] {
            let amount = read_i128(&env, &balance_key(&merchant, &target));
            out.push_back(Allocation { target, amount });
        }
        for rule in stored_rules(&env, &merchant).iter() {
            if let Target::Pot(_) = &rule.target {
                if out.iter().any(|a| a.target == rule.target) {
                    continue;
                }
                let amount = read_i128(&env, &balance_key(&merchant, &rule.target));
                out.push_back(Allocation {
                    target: rule.target,
                    amount,
                });
            }
        }
        out
    }

    pub fn platform_balance(env: Env) -> i128 {
        read_i128(&env, &DataKey::Platform)
    }

    pub fn payment(env: Env, payment_id: String) -> Option<PaidRecord> {
        env.storage().persistent().get(&DataKey::Paid(payment_id))
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        admin(&env)
    }

    /// Replaces the code, keeping every balance and rule. Admin only — so
    /// later features (refunds) do not need a new address and a re-activation.
    pub fn upgrade(env: Env, wasm_hash: BytesN<32>) {
        admin(&env).require_auth();
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(wasm_hash));
    }
}
