use soroban_sdk::{contractevent, Address, String, Vec};

use crate::types::{Allocation, Target};

/// A payment arrived and was divided. The server reads this event back by
/// transaction hash (or finds it with `getEvents`) and mirrors `allocations`
/// into the ledger as they are, so the books follow what the chain did.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub payment_id: String,
    #[topic]
    pub merchant: Address,
    pub payer: Address,
    pub amount: i128,
    pub allocations: Vec<Allocation>,
}

/// A merchant set their rules. The first one turns the rail on for them,
/// and the merchant's signature on it is the proof they own the address.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RulesSet {
    #[topic]
    pub merchant: Address,
    pub count: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub merchant: Address,
    pub target: Target,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultSet {
    #[topic]
    pub merchant: Address,
    pub pot: String,
    pub lock_until: u64,
    pub goal: i128,
}

/// Money went back to the payer, out of the pots the payment went into.
/// `allocations` is what each pot gave back (base units).
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub payment_id: String,
    #[topic]
    pub merchant: Address,
    pub to: Address,
    pub amount: i128,
    pub allocations: Vec<Allocation>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PlatformWithdrawn {
    pub to: Address,
    pub amount: i128,
}

/// Money was put straight into one of the merchant's balances, from any
/// wallet: the merchant's own, or someone else topping it up. Not a payment,
/// so it is not split; the books mirror it as a deposit, not as income.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub merchant: Address,
    pub from: Address,
    pub target: Target,
    pub amount: i128,
}

/// One merchant sent another part of a balance, inside the contract: no
/// token moved, so the contract's USDC is unchanged. It lands in what is the
/// recipient's to withdraw.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sent {
    #[topic]
    pub merchant: Address,
    #[topic]
    pub to: Address,
    pub target: Target,
    pub amount: i128,
}
