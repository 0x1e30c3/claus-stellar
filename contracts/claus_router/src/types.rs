use soroban_sdk::{contracterror, contracttype, Address, String, Vec};

/// Where a share of a payment goes. Mirrors the targets `split.service.ts`
/// `accountFor` understands: `tax_reserve`, `platform_fee`,
/// `merchant_payable` and `pos:<slug>`. A pot is named by a String rather
/// than a Symbol because pot slugs contain `-` and may be 41 characters long,
/// and a Symbol allows neither.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Target {
    Tax,
    Platform,
    Payable,
    Pot(String),
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RuleKind {
    Percent,
    Fixed,
}

/// One split rule, in the same units as `split_rules`: basis points for a
/// percent, **cents** for a fixed cut. The list is handed over already sorted
/// the way `byPriority` in `features/split/evaluate.ts` sorts it, and the
/// contract keeps that order — it is also the tie-break order.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rule {
    pub id: String,
    pub target: Target,
    pub kind: RuleKind,
    pub value: i128,
    pub priority: u32,
}

/// A share of a payment. Amounts outside `split.rs` are USDC base units
/// (7 decimals).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allocation {
    pub target: Target,
    pub amount: i128,
}

/// What a payment did, kept so it can be read back (and, later, refunded
/// from the pots it went into).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaidRecord {
    pub merchant: Address,
    pub payer: Address,
    pub amount: i128,
    pub allocations: Vec<Allocation>,
    pub ledger: u32,
}

/// A savings pot's lock. A withdrawal is allowed once the ledger time has
/// reached `lock_until`, or once the pot holds at least `goal` (when `goal`
/// is above zero). `goal` is in base units.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vault {
    pub lock_until: u64,
    pub goal: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Token,
    Rules(Address),
    Balance(Address, Target),
    Platform,
    Paid(String),
    Vault(Address, String),
    Refunded(String),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The merchant has never set rules, so the rail is not on for them.
    NotActivated = 1,
    /// This payment id has already been paid.
    AlreadyPaid = 2,
    /// The amount is zero or negative.
    BadAmount = 3,
    /// The amount is not a whole number of cents (100 000 base units).
    NotWholeCents = 4,
    /// More than `MAX_RULES` rules.
    TooManyRules = 5,
    /// A rule's value is not above zero, or its id is empty or too long.
    BadRule = 6,
    /// The percent rules add up to more than 100%.
    PercentOver100 = 7,
    /// A pot name does not match `^[a-z0-9][a-z0-9-]{0,40}$`.
    BadPotName = 8,
    /// Priorities go down somewhere in the list.
    PriorityOrder = 9,
    /// Asked to move more than the balance holds.
    Insufficient = 10,
    /// The pot is locked by its vault and neither condition is met yet.
    Locked = 11,
    /// A rule names Payable, which is always the remainder.
    PayableIsRemainder = 12,
    /// A payment id that is empty or longer than `MAX_PAYMENT_ID`.
    BadPaymentId = 13,
    /// The platform's share cannot be withdrawn by a merchant.
    NotYours = 14,
    /// No payment with this id was ever made here.
    UnknownPayment = 16,
    /// More would be refunded than the payment brought in.
    RefundTooLarge = 17,
    /// The refund is for a payment to a different merchant.
    WrongMerchant = 18,
    /// A pot that is still locked may only have its lock made stricter: no
    /// earlier date, no lower goal, and no goal added where there was none.
    Loosened = 19,
    /// A deposit names a pot the merchant's current rules do not name, or
    /// the platform's share. Money with nowhere the books can show it is
    /// refused rather than parked.
    UnknownTarget = 20,
    /// A send from a merchant to themselves: a withdrawal or nothing.
    SameMerchant = 21,
}
