extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, Event, IntoVal, String, Symbol, Val, Vec,
};

use crate::{
    split, Allocation, ClausRouter, Deposited, Sent, ClausRouterClient, Error, Paid, Rule, RuleKind, Target,
    UNIT,
};

// ── fixtures ───────────────────────────────────────────────────────────────

struct Setup<'a> {
    env: Env,
    admin: Address,
    router: ClausRouterClient<'a>,
    usdc: TokenClient<'a>,
    usdc_admin: StellarAssetClient<'a>,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let token = sac.address();
    let id = env.register(ClausRouter, (admin.clone(), token.clone()));
    Setup {
        router: ClausRouterClient::new(&env, &id),
        usdc: TokenClient::new(&env, &token),
        usdc_admin: StellarAssetClient::new(&env, &token),
        admin,
        env,
    }
}

fn s(env: &Env, v: &str) -> String {
    String::from_str(env, v)
}

fn pct(env: &Env, id: &str, target: Target, bp: i128, priority: u32) -> Rule {
    Rule {
        id: s(env, id),
        target,
        kind: RuleKind::Percent,
        value: bp,
        priority,
    }
}

fn fixed(env: &Env, id: &str, target: Target, cents: i128, priority: u32) -> Rule {
    Rule {
        id: s(env, id),
        target,
        kind: RuleKind::Fixed,
        value: cents,
        priority,
    }
}

fn pot(env: &Env, name: &str) -> Target {
    Target::Pot(s(env, name))
}

/// The demo merchant: 20% tax, 10% to an emergency pot, the rest theirs.
fn demo_rules(env: &Env) -> Vec<Rule> {
    vec![
        env,
        pct(env, "tax", Target::Tax, 2000, 0),
        pct(env, "pot", pot(env, "emergency"), 1000, 1),
    ]
}

fn dollars(d: i128) -> i128 {
    d * 100 * UNIT
}

/// Σ of every balance the contract keeps must equal what the token says
/// the contract holds. Called at the end of each money test.
fn assert_books_balance(t: &Setup, merchants: &[&Address]) {
    let mut sum = t.router.platform_balance();
    for m in merchants {
        for a in t.router.balances(m).iter() {
            sum += a.amount;
        }
    }
    assert_eq!(sum, t.usdc.balance(&t.router.address));
}

// ── pay ────────────────────────────────────────────────────────────────────

#[test]
fn pay_splits_on_arrival() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(100));
    t.router.set_rules(&merchant, &demo_rules(&t.env));

    let got = t
        .router
        .pay(&payer, &merchant, &s(&t.env, "pay_1"), &dollars(25));

    let expected = vec![
        &t.env,
        Allocation { target: Target::Tax, amount: 500 * UNIT },
        Allocation { target: pot(&t.env, "emergency"), amount: 250 * UNIT },
        Allocation { target: Target::Payable, amount: 1750 * UNIT },
    ];
    assert_eq!(got, expected);
    assert_eq!(t.router.balance(&merchant, &Target::Tax), 500 * UNIT);
    assert_eq!(t.router.balance(&merchant, &pot(&t.env, "emergency")), 250 * UNIT);
    assert_eq!(t.router.balance(&merchant, &Target::Payable), 1750 * UNIT);
    assert_eq!(t.usdc.balance(&payer), dollars(75));
    assert_eq!(t.usdc.balance(&t.router.address), dollars(25));

    let record = t.router.payment(&s(&t.env, "pay_1")).unwrap();
    assert_eq!(record.amount, dollars(25));
    assert_eq!(record.allocations, expected);
    assert_books_balance(&t, &[&merchant]);
}

#[test]
fn pay_needs_the_payers_signature() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(10));
    t.router.set_rules(&merchant, &demo_rules(&t.env));
    t.router.pay(&payer, &merchant, &s(&t.env, "p"), &dollars(10));

    let auths = t.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, payer);
}

#[test]
fn pay_publishes_the_event_the_server_reads() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(10));
    t.router.set_rules(&merchant, &demo_rules(&t.env));
    let allocations = t
        .router
        .pay(&payer, &merchant, &s(&t.env, "pay_ev"), &dollars(10));

    let event = Paid {
        payment_id: s(&t.env, "pay_ev"),
        merchant: merchant.clone(),
        payer: payer.clone(),
        amount: dollars(10),
        allocations,
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.router.address),
        [event.to_xdr(&t.env, &t.router.address)]
    );

    // The server filters getEvents on these topics: name, payment id, merchant.
    let topics = event.topics(&t.env);
    let name: Val = Symbol::new(&t.env, "paid").into_val(&t.env);
    assert_eq!(topics.len(), 3);
    assert!(topics.get(0).unwrap().shallow_eq(&name));
}

#[test]
fn the_same_payment_cannot_be_paid_twice() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(100));
    t.router.set_rules(&merchant, &demo_rules(&t.env));
    t.router.pay(&payer, &merchant, &s(&t.env, "once"), &dollars(10));

    let again = t
        .router
        .try_pay(&payer, &merchant, &s(&t.env, "once"), &dollars(10));
    assert_eq!(again, Err(Ok(Error::AlreadyPaid)));
    assert_eq!(t.usdc.balance(&payer), dollars(90));
}

#[test]
fn pay_refuses_what_is_not_whole_positive_cents() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(10));
    t.router.set_rules(&merchant, &demo_rules(&t.env));
    let id = s(&t.env, "x");
    assert_eq!(t.router.try_pay(&payer, &merchant, &id, &0), Err(Ok(Error::BadAmount)));
    assert_eq!(t.router.try_pay(&payer, &merchant, &id, &-UNIT), Err(Ok(Error::BadAmount)));
    assert_eq!(
        t.router.try_pay(&payer, &merchant, &id, &(UNIT + 1)),
        Err(Ok(Error::NotWholeCents))
    );
    assert_eq!(
        t.router.try_pay(&payer, &merchant, &s(&t.env, ""), &UNIT),
        Err(Ok(Error::BadPaymentId))
    );
}

#[test]
fn pay_refuses_a_merchant_who_never_turned_the_rail_on() {
    let t = setup();
    let merchant = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(10));
    assert_eq!(
        t.router.try_pay(&payer, &merchant, &s(&t.env, "x"), &dollars(1)),
        Err(Ok(Error::NotActivated))
    );
    assert_eq!(t.usdc.balance(&payer), dollars(10));
}

#[test]
fn platform_share_is_pooled_and_only_the_admin_takes_it() {
    let t = setup();
    let a = Address::generate(&t.env);
    let b = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(100));
    let rules = vec![&t.env, fixed(&t.env, "fee", Target::Platform, 30, 0)];
    t.router.set_rules(&a, &rules);
    t.router.set_rules(&b, &rules);
    t.router.pay(&payer, &a, &s(&t.env, "a1"), &dollars(10));
    t.router.pay(&payer, &b, &s(&t.env, "b1"), &dollars(10));
    assert_eq!(t.router.platform_balance(), 60 * UNIT);

    assert_eq!(
        t.router.try_withdraw(&a, &Target::Platform, &a, &UNIT),
        Err(Ok(Error::NotYours))
    );
    let treasury = Address::generate(&t.env);
    t.router.platform_withdraw(&treasury, &(60 * UNIT));
    assert_eq!(t.env.auths()[0].0, t.admin);
    assert_eq!(t.usdc.balance(&treasury), 60 * UNIT);
    assert_books_balance(&t, &[&a, &b]);
}

// ── rules ──────────────────────────────────────────────────────────────────

#[test]
fn set_rules_needs_the_merchants_signature_and_validates() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    t.router.set_rules(&m, &demo_rules(e));
    assert_eq!(t.env.auths()[0].0, m);
    assert_eq!(t.router.rules(&m), demo_rules(e));

    let over = vec![e, pct(e, "a", Target::Tax, 6000, 0), pct(e, "b", pot(e, "x"), 4001, 0)];
    assert_eq!(t.router.try_set_rules(&m, &over), Err(Ok(Error::PercentOver100)));

    let exactly = vec![e, pct(e, "a", Target::Tax, 6000, 0), pct(e, "b", pot(e, "x"), 4000, 0)];
    assert_eq!(t.router.try_set_rules(&m, &exactly), Ok(Ok(())));

    let zero = vec![e, fixed(e, "a", Target::Tax, 0, 0)];
    assert_eq!(t.router.try_set_rules(&m, &zero), Err(Ok(Error::BadRule)));

    let dup = vec![e, fixed(e, "a", Target::Tax, 1, 0), fixed(e, "a", pot(e, "y"), 1, 0)];
    assert_eq!(t.router.try_set_rules(&m, &dup), Err(Ok(Error::BadRule)));

    let payable = vec![e, fixed(e, "a", Target::Payable, 1, 0)];
    assert_eq!(t.router.try_set_rules(&m, &payable), Err(Ok(Error::PayableIsRemainder)));

    let order = vec![e, fixed(e, "a", Target::Tax, 1, 2), fixed(e, "b", pot(e, "y"), 1, 1)];
    assert_eq!(t.router.try_set_rules(&m, &order), Err(Ok(Error::PriorityOrder)));

    let mut many = Vec::new(e);
    for i in 0..11u32 {
        let id = std::format!("r{i}");
        many.push_back(fixed(e, &id, Target::Tax, 1, 0));
    }
    assert_eq!(t.router.try_set_rules(&m, &many), Err(Ok(Error::TooManyRules)));
}

#[test]
fn pot_names_follow_the_ledgers_pattern() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    for good in ["a", "rent", "holiday-fund", "0x", "a23456789012345678901234567890123456789012"[..41].as_ref()] {
        let rules = vec![e, fixed(e, "r", pot(e, good), 1, 0)];
        assert_eq!(t.router.try_set_rules(&m, &rules), Ok(Ok(())), "{good}");
    }
    for bad in ["", "-rent", "Rent", "rent_fund", "rent fund", "a234567890123456789012345678901234567890123"] {
        let rules = vec![e, fixed(e, "r", pot(e, bad), 1, 0)];
        assert_eq!(t.router.try_set_rules(&m, &rules), Err(Ok(Error::BadPotName)), "{bad}");
    }
}

// ── withdraw and vaults ────────────────────────────────────────────────────

#[test]
fn withdraw_moves_only_what_is_held_and_needs_the_merchant() {
    let t = setup();
    let m = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(25));
    t.router.set_rules(&m, &demo_rules(&t.env));
    t.router.pay(&payer, &m, &s(&t.env, "p"), &dollars(25));

    assert_eq!(
        t.router.try_withdraw(&m, &Target::Payable, &m, &(1751 * UNIT)),
        Err(Ok(Error::Insufficient))
    );
    assert_eq!(
        t.router.try_withdraw(&m, &Target::Payable, &m, &0),
        Err(Ok(Error::BadAmount))
    );
    t.router.withdraw(&m, &Target::Payable, &m, &(1750 * UNIT));
    assert_eq!(t.env.auths()[0].0, m);
    assert_eq!(t.usdc.balance(&m), 1750 * UNIT);
    assert_eq!(t.router.balance(&m, &Target::Payable), 0);
    assert_books_balance(&t, &[&m]);
}

// ── deposit ────────────────────────────────────────────────────────────────

#[test]
fn deposit_goes_whole_into_the_named_balance_from_any_wallet() {
    let t = setup();
    let m = Address::generate(&t.env);
    let friend = Address::generate(&t.env);
    t.usdc_admin.mint(&m, &dollars(50));
    t.usdc_admin.mint(&friend, &dollars(20));
    t.router.set_rules(&m, &demo_rules(&t.env));

    // The merchant's own top-up: not split, all of it in the pot.
    t.router.deposit(&m, &m, &pot(&t.env, "emergency"), &dollars(30));
    assert_eq!(t.router.balance(&m, &pot(&t.env, "emergency")), dollars(30));
    assert_eq!(t.router.balance(&m, &Target::Tax), 0);

    // Someone else's wallet: only they sign.
    t.router.deposit(&friend, &m, &Target::Payable, &dollars(20));
    assert_eq!(t.env.auths()[0].0, friend);
    let event = Deposited {
        merchant: m.clone(),
        from: friend.clone(),
        target: Target::Payable,
        amount: dollars(20),
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.router.address),
        [event.to_xdr(&t.env, &t.router.address)]
    );
    assert_eq!(t.router.balance(&m, &Target::Payable), dollars(20));
    assert_eq!(t.usdc.balance(&friend), 0);
    assert_books_balance(&t, &[&m]);
}

#[test]
fn deposit_refuses_somewhere_the_books_cannot_show() {
    let t = setup();
    let m = Address::generate(&t.env);
    let stranger = Address::generate(&t.env);
    t.usdc_admin.mint(&m, &dollars(10));
    assert_eq!(
        t.router.try_deposit(&m, &stranger, &Target::Payable, &dollars(1)),
        Err(Ok(Error::NotActivated))
    );
    t.router.set_rules(&m, &demo_rules(&t.env));
    assert_eq!(
        t.router.try_deposit(&m, &m, &pot(&t.env, "holiday"), &dollars(1)),
        Err(Ok(Error::UnknownTarget))
    );
    assert_eq!(
        t.router.try_deposit(&m, &m, &Target::Platform, &dollars(1)),
        Err(Ok(Error::UnknownTarget))
    );
    assert_eq!(
        t.router.try_deposit(&m, &m, &Target::Tax, &(UNIT + 1)),
        Err(Ok(Error::NotWholeCents))
    );
    assert_eq!(
        t.router.try_deposit(&m, &m, &Target::Tax, &0),
        Err(Ok(Error::BadAmount))
    );
    assert_eq!(t.usdc.balance(&m), dollars(10));
}

#[test]
fn a_deposit_into_a_locked_pot_stays_locked() {
    let t = setup();
    let m = Address::generate(&t.env);
    t.usdc_admin.mint(&m, &dollars(10));
    t.router.set_rules(&m, &demo_rules(&t.env));
    t.router.set_vault(&m, &s(&t.env, "emergency"), &u64::MAX, &dollars(100));
    t.router.deposit(&m, &m, &pot(&t.env, "emergency"), &dollars(10));
    assert_eq!(
        t.router.try_withdraw(&m, &pot(&t.env, "emergency"), &m, &dollars(10)),
        Err(Ok(Error::Locked))
    );
}

// ── send ───────────────────────────────────────────────────────────────────

#[test]
fn send_moves_a_balance_to_another_merchant_inside_the_contract() {
    let t = setup();
    let a = Address::generate(&t.env);
    let b = Address::generate(&t.env);
    t.usdc_admin.mint(&a, &dollars(50));
    t.router.set_rules(&a, &demo_rules(&t.env));
    t.router.set_rules(&b, &demo_rules(&t.env));
    t.router.deposit(&a, &a, &Target::Payable, &dollars(50));
    let held = t.usdc.balance(&t.router.address);

    t.router.send(&a, &Target::Payable, &b, &dollars(20));
    assert_eq!(t.env.auths()[0].0, a);
    let event = Sent {
        merchant: a.clone(),
        to: b.clone(),
        target: Target::Payable,
        amount: dollars(20),
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.router.address),
        [event.to_xdr(&t.env, &t.router.address)]
    );
    assert_eq!(t.router.balance(&a, &Target::Payable), dollars(30));
    assert_eq!(t.router.balance(&b, &Target::Payable), dollars(20));
    // Not one token moved: the contract holds what it held.
    assert_eq!(t.usdc.balance(&t.router.address), held);
    assert_books_balance(&t, &[&a, &b]);
}

#[test]
fn send_keeps_the_same_guards_as_a_withdrawal() {
    let t = setup();
    let a = Address::generate(&t.env);
    let b = Address::generate(&t.env);
    let nobody = Address::generate(&t.env);
    t.usdc_admin.mint(&a, &dollars(20));
    t.router.set_rules(&a, &demo_rules(&t.env));
    t.router.set_rules(&b, &demo_rules(&t.env));
    t.router.deposit(&a, &a, &pot(&t.env, "emergency"), &dollars(10));
    t.router.deposit(&a, &a, &Target::Payable, &dollars(10));

    assert_eq!(
        t.router.try_send(&a, &Target::Payable, &nobody, &dollars(1)),
        Err(Ok(Error::NotActivated))
    );
    assert_eq!(
        t.router.try_send(&a, &Target::Payable, &a, &dollars(1)),
        Err(Ok(Error::SameMerchant))
    );
    assert_eq!(
        t.router.try_send(&a, &Target::Payable, &b, &dollars(11)),
        Err(Ok(Error::Insufficient))
    );
    assert_eq!(
        t.router.try_send(&a, &Target::Platform, &b, &dollars(1)),
        Err(Ok(Error::NotYours))
    );
    assert_eq!(
        t.router.try_send(&a, &Target::Payable, &b, &(UNIT + 1)),
        Err(Ok(Error::NotWholeCents))
    );
    t.router.set_vault(&a, &s(&t.env, "emergency"), &u64::MAX, &0);
    assert_eq!(
        t.router.try_send(&a, &pot(&t.env, "emergency"), &b, &dollars(1)),
        Err(Ok(Error::Locked))
    );
    assert_eq!(t.router.balance(&b, &Target::Payable), 0);
}

#[test]
fn a_locked_pot_opens_by_date_or_by_goal() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    let payer = Address::generate(e);
    t.usdc_admin.mint(&payer, &dollars(1000));
    t.router.set_rules(&m, &demo_rules(e));
    e.ledger().set_timestamp(1_000);
    t.router.set_vault(&m, &s(e, "emergency"), &5_000, &(1000 * UNIT)); // $10 goal

    t.router.pay(&payer, &m, &s(e, "p1"), &dollars(25)); // pot: $2.50
    let pot_t = pot(e, "emergency");
    assert_eq!(t.router.try_withdraw(&m, &pot_t, &m, &UNIT), Err(Ok(Error::Locked)));

    // By goal: $100 more puts $10 more in the pot, reaching the goal.
    t.router.pay(&payer, &m, &s(e, "p2"), &dollars(100));
    assert_eq!(t.router.try_withdraw(&m, &pot_t, &m, &UNIT), Ok(Ok(())));

    // By date: a fresh lock with no goal opens once the time has come.
    t.router.set_vault(&m, &s(e, "emergency"), &9_000, &0);
    assert_eq!(t.router.try_withdraw(&m, &pot_t, &m, &UNIT), Err(Ok(Error::Locked)));
    e.ledger().set_timestamp(9_000);
    assert_eq!(t.router.try_withdraw(&m, &pot_t, &m, &UNIT), Ok(Ok(())));
    assert_eq!(
        t.router.vault(&m, &s(e, "emergency")).unwrap().lock_until,
        9_000
    );
    assert_books_balance(&t, &[&m]);
}

/// A merchant with $2.50 in "emergency" and a lock on it until t=5000 or
/// a $10 goal, at t=1000: locked by both roads.
fn locked_pot<'a>() -> (Setup<'a>, Address) {
    let t = setup();
    let m = Address::generate(&t.env);
    let payer = Address::generate(&t.env);
    t.usdc_admin.mint(&payer, &dollars(1000));
    t.router.set_rules(&m, &demo_rules(&t.env));
    t.env.ledger().set_timestamp(1_000);
    t.router.set_vault(&m, &s(&t.env, "emergency"), &5_000, &(1000 * UNIT));
    t.router.pay(&payer, &m, &s(&t.env, "p1"), &dollars(25));
    (t, m)
}

#[test]
fn a_locked_pot_cannot_be_unlocked_by_its_owner() {
    let (t, m) = locked_pot();
    let e = &t.env;
    let name = s(e, "emergency");
    assert_eq!(
        t.router.try_set_vault(&m, &name, &0, &0),
        Err(Ok(Error::Loosened))
    );
    // The refusal changed nothing: the lock and the money are where they were.
    assert_eq!(t.router.vault(&m, &name).unwrap().lock_until, 5_000);
    assert_eq!(
        t.router.try_withdraw(&m, &pot(e, "emergency"), &m, &UNIT),
        Err(Ok(Error::Locked))
    );
}

#[test]
fn a_locked_pot_refuses_an_earlier_date() {
    let (t, m) = locked_pot();
    let name = s(&t.env, "emergency");
    assert_eq!(
        t.router.try_set_vault(&m, &name, &4_999, &(1000 * UNIT)),
        Err(Ok(Error::Loosened))
    );
}

#[test]
fn a_locked_pot_refuses_a_lower_goal() {
    let (t, m) = locked_pot();
    let name = s(&t.env, "emergency");
    assert_eq!(
        t.router.try_set_vault(&m, &name, &5_000, &(999 * UNIT)),
        Err(Ok(Error::Loosened))
    );
    // Down to one base unit, which the $2.50 held would satisfy at once.
    assert_eq!(
        t.router.try_set_vault(&m, &name, &5_000, &1),
        Err(Ok(Error::Loosened))
    );
}

#[test]
fn a_locked_pot_without_a_goal_refuses_one_being_added() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    let name = s(e, "emergency");
    e.ledger().set_timestamp(1_000);
    t.router.set_vault(&m, &name, &5_000, &0);
    assert_eq!(
        t.router.try_set_vault(&m, &name, &9_000, &(1_000_000 * UNIT)),
        Err(Ok(Error::Loosened))
    );
}

#[test]
fn a_locked_pot_accepts_a_later_date_a_higher_goal_or_no_goal() {
    let (t, m) = locked_pot();
    let e = &t.env;
    let name = s(e, "emergency");
    // The same lock again is not looser.
    assert_eq!(t.router.try_set_vault(&m, &name, &5_000, &(1000 * UNIT)), Ok(Ok(())));
    assert_eq!(t.router.try_set_vault(&m, &name, &6_000, &(2000 * UNIT)), Ok(Ok(())));
    // Dropping the goal takes a road away, so it tightens.
    assert_eq!(t.router.try_set_vault(&m, &name, &6_000, &0), Ok(Ok(())));
    let v = t.router.vault(&m, &name).unwrap();
    assert_eq!((v.lock_until, v.goal), (6_000, 0));
    // And once dropped it cannot come back while the pot is locked.
    assert_eq!(
        t.router.try_set_vault(&m, &name, &6_000, &(2000 * UNIT)),
        Err(Ok(Error::Loosened))
    );
}

#[test]
fn an_open_pot_accepts_any_new_lock() {
    // Open by date.
    let (t, m) = locked_pot();
    let e = &t.env;
    let name = s(e, "emergency");
    e.ledger().set_timestamp(5_000);
    assert_eq!(t.router.try_set_vault(&m, &name, &0, &0), Ok(Ok(())));
    assert_eq!(t.router.try_set_vault(&m, &name, &7_000, &(500 * UNIT)), Ok(Ok(())));

    // Open by goal: $100 more puts $10 more in the pot, past the $10 goal.
    let (t, m) = locked_pot();
    let e = &t.env;
    let name = s(e, "emergency");
    let payer = Address::generate(e);
    t.usdc_admin.mint(&payer, &dollars(100));
    t.router.pay(&payer, &m, &s(e, "p2"), &dollars(100));
    assert_eq!(t.router.try_set_vault(&m, &name, &1_500, &0), Ok(Ok(())));

    // A pot that never had a vault is open too.
    let fresh = Address::generate(e);
    assert_eq!(t.router.try_set_vault(&fresh, &name, &9_000, &1), Ok(Ok(())));
}

#[test]
fn balances_list_tax_payable_and_each_pot() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    let rules = vec![
        e,
        pct(e, "a", pot(e, "rent"), 1000, 0),
        pct(e, "b", pot(e, "rent"), 500, 0),
        pct(e, "c", pot(e, "fun"), 500, 1),
    ];
    t.router.set_rules(&m, &rules);
    let listed: std::vec::Vec<Target> = t.router.balances(&m).iter().map(|a| a.target).collect();
    assert_eq!(
        listed,
        std::vec![Target::Tax, Target::Payable, pot(e, "rent"), pot(e, "fun")]
    );
}

// ── the split, held to evaluate.ts ─────────────────────────────────────────

fn target_from(env: &Env, name: &str) -> Target {
    match name {
        "tax_reserve" => Target::Tax,
        "platform_fee" => Target::Platform,
        "merchant_payable" => Target::Payable,
        other => match other.strip_prefix("pos:") {
            Some(slug) => Target::Pot(s(env, slug)),
            None => panic!("unknown target {other}"),
        },
    }
}

fn vector_rules(env: &Env, case: &serde_json::Value) -> Vec<Rule> {
    let mut rules = Vec::new(env);
    for r in case["rules"].as_array().unwrap() {
        rules.push_back(Rule {
            id: s(env, r["id"].as_str().unwrap()),
            target: target_from(env, r["target"].as_str().unwrap()),
            kind: match r["kind"].as_str().unwrap() {
                "percent" => RuleKind::Percent,
                _ => RuleKind::Fixed,
            },
            value: r["value"].as_str().unwrap().parse().unwrap(),
            priority: r["priority"].as_u64().unwrap() as u32,
        });
    }
    rules
}

fn vector_expected(env: &Env, case: &serde_json::Value) -> Vec<Allocation> {
    let mut out = Vec::new(env);
    for a in case["expected"].as_array().unwrap() {
        out.push_back(Allocation {
            target: target_from(env, a["target"].as_str().unwrap()),
            amount: a["cents"].as_str().unwrap().parse().unwrap(),
        });
    }
    out
}

fn vectors() -> serde_json::Value {
    serde_json::from_str(include_str!("../../test-vectors/split.json")).unwrap()
}

#[test]
fn split_matches_evaluate_ts_for_every_vector() {
    let env = Env::default();
    let all = vectors();
    let cases = all["cases"].as_array().unwrap();
    assert!(cases.len() >= 200);
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let cents: i128 = case["amountCents"].as_str().unwrap().parse().unwrap();
        let got = split::evaluate(&env, cents, &vector_rules(&env, case));
        assert_eq!(got, vector_expected(&env, case), "{name}");
        let total: i128 = got.iter().map(|a| a.amount).sum();
        assert_eq!(total, cents, "{name}: a cent was lost or invented");
    }
}

#[test]
fn pay_matches_evaluate_ts_end_to_end() {
    let t = setup();
    let all = vectors();
    let mut merchants: std::vec::Vec<Address> = std::vec::Vec::new();
    for (i, case) in all["cases"].as_array().unwrap().iter().take(40).enumerate() {
        let merchant = Address::generate(&t.env);
        let payer = Address::generate(&t.env);
        let cents: i128 = case["amountCents"].as_str().unwrap().parse().unwrap();
        t.usdc_admin.mint(&payer, &(cents * UNIT));
        let rules = vector_rules(&t.env, case);
        if rules.is_empty() {
            continue; // an empty list means "not activated" on chain
        }
        t.router.set_rules(&merchant, &rules);
        let id = std::format!("v{i}");
        let got = t.router.pay(&payer, &merchant, &s(&t.env, &id), &(cents * UNIT));
        let mut want = Vec::new(&t.env);
        for a in vector_expected(&t.env, case).iter() {
            want.push_back(Allocation { target: a.target, amount: a.amount * UNIT });
        }
        assert_eq!(got, want, "{}", case["name"]);
        merchants.push(merchant);
        let refs: std::vec::Vec<&Address> = merchants.iter().collect();
        assert_books_balance(&t, &refs);
    }
}

// ── refunds, held to reverse.ts ────────────────────────────────────────────

fn cents_list(env: &Env, list: &serde_json::Value) -> Vec<Allocation> {
    let mut out = Vec::new(env);
    for a in list.as_array().unwrap() {
        out.push_back(Allocation {
            target: target_from(env, a["target"].as_str().unwrap()),
            amount: a["cents"].as_str().unwrap().parse().unwrap(),
        });
    }
    out
}

#[test]
fn refund_matches_reverse_ts_for_every_vector() {
    let env = Env::default();
    let all: serde_json::Value =
        serde_json::from_str(include_str!("../../test-vectors/refund.json")).unwrap();
    let cases = all["cases"].as_array().unwrap();
    assert!(cases.len() >= 200);
    for case in cases {
        let shares = cents_list(&env, &case["shares"]);
        for step in case["steps"].as_array().unwrap() {
            let before: i128 = step["beforeCents"].as_str().unwrap().parse().unwrap();
            let total: i128 = step["totalCents"].as_str().unwrap().parse().unwrap();
            let got = crate::refund::reversal(&env, &shares, before, total);
            assert_eq!(got, cents_list(&env, &step["expected"]), "{}", case["name"]);
        }
    }
}

#[test]
fn refund_gives_back_out_of_the_pots_the_payment_went_into() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    let payer = Address::generate(e);
    t.usdc_admin.mint(&payer, &dollars(25));
    t.router.set_rules(&m, &demo_rules(e));
    t.router.pay(&payer, &m, &s(e, "p"), &dollars(25)); // 5.00 / 2.50 / 17.50

    let back = t.router.refund(&m, &s(e, "p"), &(1000 * UNIT)); // $10
    assert_eq!(t.env.auths()[0].0, m);
    assert_eq!(
        back,
        vec![
            e,
            Allocation { target: Target::Tax, amount: 200 * UNIT },
            Allocation { target: pot(e, "emergency"), amount: 100 * UNIT },
            Allocation { target: Target::Payable, amount: 700 * UNIT },
        ]
    );
    assert_eq!(t.usdc.balance(&payer), dollars(10));
    assert_eq!(t.router.refunded(&s(e, "p")), dollars(10));
    assert_books_balance(&t, &[&m]);

    // The rest in two goes adds up to the payment exactly.
    t.router.refund(&m, &s(e, "p"), &(700 * UNIT));
    t.router.refund(&m, &s(e, "p"), &(800 * UNIT));
    assert_eq!(t.usdc.balance(&payer), dollars(25));
    for a in t.router.balances(&m).iter() {
        assert_eq!(a.amount, 0, "{:?}", a.target);
    }
    assert_eq!(
        t.router.try_refund(&m, &s(e, "p"), &UNIT),
        Err(Ok(Error::RefundTooLarge))
    );
    assert_books_balance(&t, &[&m]);
}

#[test]
fn refund_refuses_what_it_cannot_honestly_do() {
    let t = setup();
    let e = &t.env;
    let m = Address::generate(e);
    let other = Address::generate(e);
    let payer = Address::generate(e);
    t.usdc_admin.mint(&payer, &dollars(25));
    t.router.set_rules(&m, &demo_rules(e));
    t.router.set_rules(&other, &demo_rules(e));
    t.router.pay(&payer, &m, &s(e, "p"), &dollars(25));

    assert_eq!(t.router.try_refund(&m, &s(e, "nope"), &UNIT), Err(Ok(Error::UnknownPayment)));
    assert_eq!(t.router.try_refund(&other, &s(e, "p"), &UNIT), Err(Ok(Error::WrongMerchant)));
    assert_eq!(t.router.try_refund(&m, &s(e, "p"), &(UNIT + 1)), Err(Ok(Error::NotWholeCents)));
    assert_eq!(t.router.try_refund(&m, &s(e, "p"), &dollars(26)), Err(Ok(Error::RefundTooLarge)));

    // Once the merchant has withdrawn their share, a full refund cannot be
    // paid from the pots — it fails rather than taking it from elsewhere.
    t.router.withdraw(&m, &Target::Payable, &m, &(1750 * UNIT));
    assert_eq!(t.router.try_refund(&m, &s(e, "p"), &dollars(25)), Err(Ok(Error::Insufficient)));
    assert_eq!(t.router.refunded(&s(e, "p")), 0);
    assert_books_balance(&t, &[&m, &other]);
}
