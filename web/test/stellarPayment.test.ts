import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChainEvent } from "../src/features/stellar/events";
import { MERCHANT, PAYER, ROUTER } from "./fixtures/stellarPaidEvent";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// The Stellar rail end to end against a real Postgres (skipped when none is
// reachable). Only `server/modules/stellar/rpc.ts` — the network — is
// stubbed: activation, the checks on what was signed, the reading of
// events, the ledger, idempotency and the invoice all run for real.
const available = await postgresAvailable();

const OTHER = "GBS43BF24ENNS3KPACUZVKK2VYPOZVBQO2CISGZ777RYGOPYC2FT6S3K";
const SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const UNIT = 100_000n;
const h = (n: number) => n.toString(16).padStart(64, "0");

type Call = { source: string; contractId: string; fn: string; args: unknown[] };

const state = vi.hoisted(() => ({
  call: null as unknown as Call,
  nextHash: "",
  submitted: 0,
  txStatus: new Map<string, "SUCCESS" | "FAILED">(),
  events: new Map<string, unknown[]>(),
  stream: [] as unknown[],
  standing: { exists: true, trustline: true, units: 10n ** 12n },
  refunded: 0n,
  vault: null as { lock_until: bigint; goal: bigint } | null,
  potUnits: 0n,
}));

vi.mock("../src/server/modules/stellar/rpc", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/server/modules/stellar/rpc")>();
  return {
    ...actual,
    config: () => ({
      network: "testnet",
      passphrase: "Test SDF Network ; September 2015",
      rpcUrl: "http://rpc.test",
      horizonUrl: "http://horizon.test",
      contractId: "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2",
      usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      readAccount: "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU",
      platformAddress: null,
      reflectorFx: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
      reflectorCex: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
      reflectorMaxAgeSeconds: 259200,
    }),
    prepareInvoke: async (source: string, _id: string, fn: string) =>
      `XDR:${fn}:${source}`,
    simulateView: async (_id: string, fn: string) => {
      if (fn === "refunded") return state.refunded;
      if (fn === "platform_balance") return 0n;
      if (fn === "vault") return state.vault;
      if (fn === "balance") return state.potUnits;
      if (fn === "balances") return [];
      if (fn === "rules")
        return [
          {
            id: "pot",
            kind: ["Percent"],
            priority: 1,
            target: ["Pot", "emergency"],
            value: 1000n,
          },
        ];
      return null;
    },
    decodeCall: () => state.call,
    submit: async () => {
      state.submitted++;
      return state.nextHash;
    },
    readTx: async (hash: string) => {
      const status = state.txStatus.get(hash);
      return status
        ? { status, ledger: 100 }
        : { status: "NOT_FOUND", ledger: null };
    },
    eventsOfTx: async (_id: string, hash: string) =>
      state.events.get(hash) ?? [],
    eventsSince: async () => ({
      // Like the RPC behind a cursor: each event is handed out once.
      events: state.stream.splice(0),
      cursor: "cursor-1",
      latestLedger: 200,
      oldestLedger: 1,
    }),
    ledgerWindow: async () => ({ oldest: 1, latest: 200 }),
    usdcStanding: async () => state.standing,
  };
});

/** A claus_router event as getEvents + scValToNative would hand it over. */
function event(
  hash: string,
  topics: unknown[],
  data: unknown,
  contractId = ROUTER,
): ChainEvent {
  return {
    contractId,
    txHash: hash,
    ledger: 100,
    id: `${hash}-1`,
    topics,
    data,
  };
}

/** The contract's split of `cents` for the demo rules: 20% tax, 10% pot, rest yours. */
function demoSplit(cents: bigint) {
  const tax = (cents * 2000n) / 10_000n;
  const pot = (cents * 1000n) / 10_000n;
  return [
    { amount: tax * UNIT, target: ["Tax"] },
    { amount: pot * UNIT, target: ["Pot", "emergency"] },
    { amount: (cents - tax - pot) * UNIT, target: ["Payable"] },
  ];
}

const paidEvent = (
  hash: string,
  paymentId: string,
  cents: bigint,
  over: Partial<ChainEvent> = {},
) =>
  ({
    ...event(hash, ["paid", paymentId, MERCHANT], {
      allocations: demoSplit(cents),
      amount: cents * UNIT,
      payer: PAYER,
    }),
    ...over,
  }) satisfies ChainEvent;

describe.skipIf(!available)("Stellar rail (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let invoices: typeof import("../src/server/modules/invoices/invoices.service");
  let split: typeof import("../src/server/modules/ledger/split.service");
  let ledger: typeof import("../src/server/modules/ledger/ledger.service");
  let stellar: typeof import("../src/server/modules/stellar/stellar.service");
  let payouts: typeof import("../src/server/modules/payments/payouts.service");
  let errors: typeof import("../src/server/modules/stellar/stellar.errors");
  let temp: IsolatedDb;
  const owner = "warung";

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_READ_ACCOUNT = PAYER;
    db = await import("../src/server/db/client");
    invoices = await import("../src/server/modules/invoices/invoices.service");
    split = await import("../src/server/modules/ledger/split.service");
    ledger = await import("../src/server/modules/ledger/ledger.service");
    stellar = await import("../src/server/modules/stellar/stellar.service");
    payouts = await import("../src/server/modules/payments/payouts.service");
    errors = await import("../src/server/modules/stellar/stellar.errors");
  });

  afterAll(async () => {
    delete process.env.CLAUS_ROUTER_CONTRACT_ID;
    delete process.env.STELLAR_READ_ACCOUNT;
    await db?.closeDb();
    await temp?.dispose();
  });

  const invoiceFor = (number: string, unitPrice: string) =>
    invoices.createInvoice(owner, {
      number,
      clientName: "Acme",
      clientEmail: null,
      dueDate: "2026-12-20",
      notes: `Invoice ${number}`,
      items: [{ description: "Work", quantity: 1, unitPrice }],
      recurrence: "none",
    });

  const bal = (id: string) => ledger.balance(id);

  /** Starts a payment and has the "wallet" sign exactly what was asked. */
  async function pay(number: string, unitPrice: string, hash: string) {
    const invoice = await invoiceFor(number, unitPrice);
    const order = await stellar.startStellarPayment(invoice.token, PAYER);
    state.call = {
      source: PAYER,
      contractId: ROUTER,
      fn: "pay",
      args: [PAYER, MERCHANT, order.paymentId, BigInt(order.units)],
    };
    state.nextHash = hash;
    state.txStatus.set(hash, "SUCCESS");
    state.events.set(hash, [
      paidEvent(hash, order.paymentId, BigInt(order.amountMinor)),
    ]);
    return { invoice, order };
  }

  it("refuses a payment to a merchant who has not turned the rail on", async () => {
    const invoice = await invoiceFor("S-000", "5.00");
    await expect(
      stellar.startStellarPayment(invoice.token, PAYER),
    ).rejects.toBeInstanceOf(errors.NotActivatedError);
    expect((await stellar.railFor(owner)).enabled).toBe(false);
  });

  it("activates when the merchant signs exactly their own rules", async () => {
    await split.createRule(owner, {
      name: "Tax",
      target: "tax_reserve",
      kind: "percent",
      value: "2000",
      priority: 0,
    });
    await split.createRule(owner, {
      name: "Emergency",
      target: "pos:emergency",
      kind: "percent",
      value: "1000",
      priority: 1,
    });
    const prepared = await stellar.prepareActivation(owner, MERCHANT);
    expect(prepared.xdr).toBe(`XDR:set_rules:${MERCHANT}`);
    const rules = await split.activeRules(owner);

    // A signed transaction carrying different rules is refused before it is sent.
    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "set_rules",
      args: [
        MERCHANT,
        [
          {
            id: rules[0].id,
            kind: ["Percent"],
            priority: 0,
            target: ["Tax"],
            value: 9000n,
          },
        ],
      ],
    };
    await expect(
      stellar.completeActivation(owner, "signed"),
    ).rejects.toBeInstanceOf(errors.ChainMismatchError);
    expect(state.submitted).toBe(0);

    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "set_rules",
      args: [
        MERCHANT,
        [
          {
            id: rules[0].id,
            kind: ["Percent"],
            priority: 0,
            target: ["Tax"],
            value: 2000n,
          },
          {
            id: rules[1].id,
            kind: ["Percent"],
            priority: 1,
            target: ["Pot", "emergency"],
            value: 1000n,
          },
        ],
      ],
    };
    state.nextHash = h(1);
    state.txStatus.set(h(1), "SUCCESS");
    state.events.set(h(1), [
      event(h(1), ["rules_set", MERCHANT], { count: 2 }),
    ]);
    const status = await stellar.completeActivation(owner, "signed");
    expect(status.activated).toMatchObject({
      address: MERCHANT,
      activationTx: h(1),
      rulesInSync: true,
    });
    expect((await stellar.railFor(owner)).enabled).toBe(true);
  });

  it("refuses a payer who cannot pay yet, with the fix in the sentence", async () => {
    const invoice = await invoiceFor("S-001", "25.00");
    state.standing = { exists: true, trustline: false, units: 0n };
    await expect(
      stellar.startStellarPayment(invoice.token, PAYER),
    ).rejects.toThrow(/USDC trustline/);
    state.standing = { exists: true, trustline: true, units: 1n };
    await expect(
      stellar.startStellarPayment(invoice.token, PAYER),
    ).rejects.toThrow(/faucet\.circle\.com/);
    state.standing = { exists: false, trustline: false, units: 0n };
    await expect(
      stellar.startStellarPayment(invoice.token, PAYER),
    ).rejects.toThrow(/Friendbot/);
    state.standing = { exists: true, trustline: true, units: 10n ** 12n };
  });

  it("turns a confirmed payment into a paid invoice and the contract's split in the books", async () => {
    const { invoice, order } = await pay("S-002", "25.00", h(2));
    expect(order).toMatchObject({
      amountMinor: "2500",
      units: "250000000",
      network: "testnet",
    });
    const result = await stellar.submitStellarPayment(
      order.paymentId,
      "signed",
    );
    expect(result).toMatchObject({
      recorded: true,
      becamePaid: true,
      hash: h(2),
    });

    expect(await invoices.publicInvoice(invoice.token)).toMatchObject({
      status: "paid",
      paidMinor: "2500",
    });
    expect(await bal(ledger.account.stellarUsdc())).toBe(2500n);
    expect(await bal(ledger.account.taxReserve(owner))).toBe(500n);
    expect(await bal(ledger.account.pos(owner, "emergency"))).toBe(250n);
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(1750n);
    expect(await bal(ledger.account.inFlight(owner))).toBe(0n);
    expect(await ledger.trialBalance()).toBe(0n);
  });

  it("records it once however many times it arrives", async () => {
    const [row] = await db
      .getDb()
      .select()
      .from(db.payments)
      .where(eq(db.payments.captureId, `stellar:${h(2)}`));
    const again = await stellar.confirmStellarPayment(h(2), row.id);
    expect(again.recorded).toBe(false);
    state.stream = state.events.get(h(2)) ?? [];
    expect(await stellar.syncStellarEvents()).toMatchObject({
      configured: true,
      failed: 0,
    });
    state.stream = [];
    expect(await bal(ledger.account.stellarUsdc())).toBe(2500n);
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(1750n);
    expect(await ledger.trialBalance()).toBe(0n);
  });

  it("finds a payment whose payer closed the tab, through the watcher", async () => {
    const { invoice } = await pay("S-003", "10.00", h(3));
    // Nobody called submit or confirm; the event is only on the chain.
    state.stream = state.events.get(h(3)) ?? [];
    const run = await stellar.syncStellarEvents();
    state.stream = [];
    expect(run).toMatchObject({ applied: 1, failed: 0 });
    expect(await invoices.publicInvoice(invoice.token)).toMatchObject({
      status: "paid",
    });
    expect(await bal(ledger.account.stellarUsdc())).toBe(3500n);
  });

  it("books what the chain did even when the rules have moved on since", async () => {
    await split.createRule(owner, {
      name: "Rent",
      target: "pos:rent",
      kind: "percent",
      value: "5000",
      priority: 2,
    });
    expect((await stellar.stellarStatus(owner)).activated?.rulesInSync).toBe(
      false,
    );
    await pay("S-004", "100.00", h(4));
    const [row] = await db
      .getDb()
      .select()
      .from(db.payments)
      .where(eq(db.payments.amountMinor, "10000"));
    await stellar.confirmStellarPayment(h(4), row.id);
    // 20 / 10 / 70 as the contract split it — not 50% to rent.
    expect(await bal(ledger.account.pos(owner, "rent"))).toBe(0n);
    expect(await bal(ledger.account.taxReserve(owner))).toBe(
      500n + 200n + 2000n,
    );
    expect(await ledger.trialBalance()).toBe(0n);
  });

  it("refuses a signed transaction that is not the payment that was started", async () => {
    const { order } = await pay("S-005", "5.00", h(5));
    const before = state.submitted;
    for (const bad of [
      { ...state.call, args: [PAYER, MERCHANT, order.paymentId, 1n] },
      { ...state.call, args: [PAYER, OTHER, order.paymentId, 50_000_000n] },
      { ...state.call, contractId: SAC },
      { ...state.call, fn: "withdraw" },
      { ...state.call, source: OTHER },
    ]) {
      state.call = bad as Call;
      await expect(
        stellar.submitStellarPayment(order.paymentId, "signed"),
      ).rejects.toBeInstanceOf(errors.ChainMismatchError);
    }
    expect(state.submitted).toBe(before);
  });

  it("refuses an event that does not match, and records nothing", async () => {
    const { order } = await pay("S-006", "5.00", h(6));
    const cash = await bal(ledger.account.stellarUsdc());

    state.events.set(h(6), [paidEvent(h(6), order.paymentId, 400n)]); // wrong amount
    await expect(
      stellar.confirmStellarPayment(h(6), order.paymentId),
    ).rejects.toThrow(/different amount/);

    state.events.set(h(6), [
      {
        ...paidEvent(h(6), order.paymentId, 500n),
        topics: ["paid", order.paymentId, OTHER],
      },
    ]);
    await expect(
      stellar.confirmStellarPayment(h(6), order.paymentId),
    ).rejects.toThrow(/different merchant/);

    state.txStatus.set(h(7), "FAILED");
    await expect(
      stellar.confirmStellarPayment(h(7), order.paymentId),
    ).rejects.toBeInstanceOf(errors.TxFailedError);
    await expect(
      stellar.confirmStellarPayment(h(8), order.paymentId),
    ).rejects.toBeInstanceOf(errors.TxPendingError);
    await expect(
      stellar.confirmStellarPayment("nope", order.paymentId),
    ).rejects.toBeInstanceOf(errors.TxFailedError);

    expect(await bal(ledger.account.stellarUsdc())).toBe(cash);
  });

  it("lets the watcher pass over a payment that is not ours, and says so", async () => {
    state.txStatus.set(h(9), "SUCCESS");
    state.stream = [paidEvent(h(9), "stranger", 100n)];
    const run = await stellar.syncStellarEvents();
    state.stream = [];
    expect(run).toMatchObject({ applied: 0, failed: 0 });
    const notes = await db
      .getDb()
      .select()
      .from(db.auditLog)
      .where(eq(db.auditLog.action, "stellar.unmatched"));
    expect(
      notes.some((n) => JSON.stringify(n.detail).includes("stranger")),
    ).toBe(true);
  });

  it("mirrors a withdrawal into the books and the payouts list", async () => {
    const payable = await bal(ledger.account.merchantPayable(owner));
    await stellar.prepareWithdraw(owner, {
      target: "merchant_payable",
      amountMinor: 1750n,
    });
    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "withdraw",
      args: [MERCHANT, ["Payable"], MERCHANT, 175_000_000n],
    };
    state.nextHash = h(10);
    state.txStatus.set(h(10), "SUCCESS");
    state.events.set(h(10), [
      event(h(10), ["withdrawn", MERCHANT], {
        amount: 175_000_000n,
        target: ["Payable"],
        to: MERCHANT,
      }),
    ]);
    await stellar.completeWithdraw(owner, "signed");
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(
      payable - 1750n,
    );
    const [payout] = await db
      .getDb()
      .select()
      .from(db.payouts)
      .where(eq(db.payouts.txHash, h(10)));
    expect(payout).toMatchObject({
      rail: "stellar",
      status: "paid",
      amountMinor: "1750",
      destination: MERCHANT,
    });
    // Arriving again through the watcher changes nothing.
    state.stream = state.events.get(h(10)) ?? [];
    await stellar.syncStellarEvents();
    state.stream = [];
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(
      payable - 1750n,
    );
    expect(await ledger.trialBalance()).toBe(0n);
  });

  it("refuses a withdrawal signed by someone else", async () => {
    state.call = {
      source: OTHER,
      contractId: ROUTER,
      fn: "withdraw",
      args: [OTHER, ["Payable"], OTHER, 1n],
    };
    await expect(
      stellar.completeWithdraw(owner, "signed"),
    ).rejects.toBeInstanceOf(errors.ChainMismatchError);
  });

  it("carries out a decided release only with the withdrawal it waits for", async () => {
    const payable = await bal(ledger.account.merchantPayable(owner));
    const release = await payouts.releasePayout(owner, {
      amountMinor: 1200n,
      destination: OTHER,
      intentKey: "release-to-other",
    });
    expect(release.status).toBe("pending");
    // Nothing moved yet.
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(payable);

    // A withdrawal to a different address is not this release.
    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "withdraw",
      args: [MERCHANT, ["Payable"], MERCHANT, 120_000_000n],
    };
    await expect(
      stellar.completePayout(owner, release.id, "signed"),
    ).rejects.toBeInstanceOf(errors.ChainMismatchError);

    // The one it waits for: what is theirs, to that address, that amount.
    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "withdraw",
      args: [MERCHANT, ["Payable"], OTHER, 120_000_000n],
    };
    state.nextHash = h(40);
    state.txStatus.set(h(40), "SUCCESS");
    state.events.set(h(40), [
      event(h(40), ["withdrawn", MERCHANT], {
        amount: 120_000_000n,
        target: ["Payable"],
        to: OTHER,
      }),
    ]);
    const done = await stellar.completePayout(owner, release.id, "signed");
    expect(done.status).toBe("paid");

    // The same row became paid; no second row was written for the hash.
    const rows = await db
      .getDb()
      .select()
      .from(db.payouts)
      .where(eq(db.payouts.destination, OTHER));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: release.id,
      status: "paid",
      txHash: h(40),
    });
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(
      payable - 1200n,
    );
    expect(await ledger.trialBalance()).toBe(0n);

    // And it cannot be signed again.
    await expect(
      stellar.completePayout(owner, release.id, "signed"),
    ).rejects.toThrow(/No release of yours/);
  });

  it("mirrors a refund out of the pots the contract says, and the invoice is owed again", async () => {
    const { invoice, order } = await pay("S-011", "50.00", h(11));
    await stellar.submitStellarPayment(order.paymentId, "signed");
    const tax = await bal(ledger.account.taxReserve(owner));

    await stellar.prepareRefund(owner, {
      paymentId: order.paymentId,
      amountMinor: 1000n,
    });
    state.call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "refund",
      args: [MERCHANT, order.paymentId, 100_000_000n],
    };
    state.nextHash = h(12);
    state.txStatus.set(h(12), "SUCCESS");
    state.events.set(h(12), [
      event(h(12), ["refunded", order.paymentId, MERCHANT], {
        amount: 100_000_000n,
        to: PAYER,
        allocations: [
          { amount: 20_000_000n, target: ["Tax"] },
          { amount: 10_000_000n, target: ["Pot", "emergency"] },
          { amount: 70_000_000n, target: ["Payable"] },
        ],
      }),
    ]);
    await stellar.completeRefund(owner, "signed");
    expect(await bal(ledger.account.taxReserve(owner))).toBe(tax - 200n);
    expect(await invoices.publicInvoice(invoice.token)).toMatchObject({
      status: "pending",
      paidMinor: "4000",
    });
    const rows = await db
      .getDb()
      .select()
      .from(db.refunds)
      .where(eq(db.refunds.refundId, `stellar:${h(12)}`));
    expect(rows).toHaveLength(1);
    expect(await ledger.trialBalance()).toBe(0n);

    state.refunded = 100_000_000n;
    await expect(
      stellar.prepareRefund(owner, {
        paymentId: order.paymentId,
        amountMinor: 4001n,
      }),
    ).rejects.toThrow(/more than is left/);
  });

  it("mirrors a deposit, from the owner's wallet or anyone's, whole into the chosen balance", async () => {
    const pot = await bal(ledger.account.pos(owner, "emergency"));
    const payable = await bal(ledger.account.merchantPayable(owner));
    const deposit = (
      hash: string,
      from: string,
      target: unknown[],
      cents: bigint,
    ) => {
      state.call = {
        source: from,
        contractId: ROUTER,
        fn: "deposit",
        args: [from, MERCHANT, target, cents * UNIT],
      };
      state.nextHash = hash;
      state.txStatus.set(hash, "SUCCESS");
      state.events.set(hash, [
        event(hash, ["deposited", MERCHANT], {
          amount: cents * UNIT,
          from,
          target,
        }),
      ]);
      return stellar.completeDeposit(owner, "signed");
    };

    // The owner's own wallet, into a pot: not split, all $30 lands there.
    await expect(
      stellar.prepareDeposit(owner, {
        target: "pos:emergency",
        amountMinor: 3000n,
        from: MERCHANT,
      }),
    ).resolves.toEqual({ xdr: `XDR:deposit:${MERCHANT}` });
    expect(
      await deposit(h(60), MERCHANT, ["Pot", "emergency"], 3000n),
    ).toMatchObject({ fromSelf: true });
    expect(await bal(ledger.account.pos(owner, "emergency"))).toBe(pot + 3000n);

    // Someone else's wallet signs and is the source of its own deposit.
    await expect(
      stellar.prepareDeposit(owner, {
        target: "merchant_payable",
        amountMinor: 500n,
        from: OTHER,
      }),
    ).resolves.toEqual({ xdr: `XDR:deposit:${OTHER}` });
    expect(await deposit(h(61), OTHER, ["Payable"], 500n)).toMatchObject({
      fromSelf: false,
    });
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(
      payable + 500n,
    );

    // Once, however it arrives.
    state.stream = state.events.get(h(61)) ?? [];
    await stellar.syncStellarEvents();
    state.stream = [];
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(
      payable + 500n,
    );
    expect(await ledger.trialBalance()).toBe(0n);

    // A deposit is not a sale: no payout row, no invoice touched.
    const rows = await db
      .getDb()
      .select()
      .from(db.payouts)
      .where(eq(db.payouts.txHash, h(61)));
    expect(rows).toHaveLength(0);
  });

  it("will not prepare a deposit the contract would refuse", async () => {
    // "rent" is in the dashboard's rules but not in the ones the chain holds.
    await expect(
      stellar.prepareDeposit(owner, {
        target: "pos:rent",
        amountMinor: 100n,
        from: MERCHANT,
      }),
    ).rejects.toThrow(/rules your contract holds/);
    await expect(
      stellar.prepareDeposit(owner, {
        target: "platform_fee",
        amountMinor: 100n,
        from: MERCHANT,
      }),
    ).rejects.toThrow(/your own balances/);
    state.standing = { exists: true, trustline: true, units: 99n * UNIT };
    await expect(
      stellar.prepareDeposit(owner, {
        target: "merchant_payable",
        amountMinor: 100n,
        from: OTHER,
      }),
    ).rejects.toThrow(/does not hold enough USDC/);
    state.standing = { exists: true, trustline: true, units: 10n ** 12n };
  });

  it("refuses a signed deposit that is not one into this owner's balance", async () => {
    const ok: Call = {
      source: OTHER,
      contractId: ROUTER,
      fn: "deposit",
      args: [OTHER, MERCHANT, ["Payable"], UNIT],
    };
    for (const call of [
      { ...ok, args: [OTHER, OTHER, ["Payable"], UNIT] }, // someone else's balance
      { ...ok, source: MERCHANT }, // source is not the wallet paying
      { ...ok, fn: "pay" },
      { ...ok, contractId: SAC },
    ]) {
      state.call = call;
      await expect(
        stellar.completeDeposit(owner, "signed"),
      ).rejects.toBeInstanceOf(errors.ChainMismatchError);
    }
  });

  it("sends part of a balance to another account by @username, inside the contract", async () => {
    // Before the recipient has turned the rail on there is nowhere to send.
    await expect(
      stellar.prepareSend(owner, {
        username: "@Kopi",
        target: "merchant_payable",
        amountMinor: 100n,
      }),
    ).rejects.toThrow(/@kopi cannot receive yet/);
    await db
      .getDb()
      .insert(db.stellarAccounts)
      .values({
        owner: "kopi",
        address: OTHER,
        rulesHash: "x",
        activationTx: h(70),
      });
    await expect(
      stellar.prepareSend(owner, {
        username: owner,
        target: "merchant_payable",
        amountMinor: 100n,
      }),
    ).rejects.toThrow(/Withdraw instead/);

    const mine = await bal(ledger.account.merchantPayable(owner));
    const cash = await bal(ledger.account.stellarUsdc());
    const prepared = await stellar.prepareSend(owner, {
      username: "@Kopi",
      target: "merchant_payable",
      amountMinor: 400n,
    });
    // The address is the recipient's own activation, not anything typed.
    expect(prepared.to).toEqual({ username: "kopi", address: OTHER });

    const sendCall: Call = {
      source: MERCHANT,
      contractId: ROUTER,
      fn: "send",
      args: [MERCHANT, ["Payable"], OTHER, 400n * UNIT],
    };
    // Pointed at anyone but @kopi, it is refused before it is sent.
    state.call = { ...sendCall, args: [MERCHANT, ["Payable"], PAYER, 1n] };
    const before = state.submitted;
    await expect(
      stellar.completeSend(owner, "kopi", "signed"),
    ).rejects.toBeInstanceOf(errors.ChainMismatchError);
    expect(state.submitted).toBe(before);

    state.call = sendCall;
    state.nextHash = h(71);
    state.txStatus.set(h(71), "SUCCESS");
    state.events.set(h(71), [
      event(h(71), ["sent", MERCHANT, OTHER], {
        amount: 400n * UNIT,
        target: ["Payable"],
      }),
    ]);
    await expect(
      stellar.completeSend(owner, "kopi", "signed"),
    ).resolves.toMatchObject({ to: "kopi" });
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(mine - 400n);
    expect(await bal(ledger.account.merchantPayable("kopi"))).toBe(400n);
    // No USDC left the contract.
    expect(await bal(ledger.account.stellarUsdc())).toBe(cash);
    expect(await ledger.trialBalance()).toBe(0n);

    // Each side's report sees its own half, and both still reconcile.
    const reports = await import(
      "../src/server/modules/ledger/reports.service"
    );
    const today = new Date().toISOString().slice(0, 10);
    const range = { from: today, to: today };
    const theirs = await reports.settlementFor("kopi", range);
    expect(theirs.totals.transfersMinor).toBe(400n);
    expect(theirs.reconciliation.balanced).toBe(true);
    const ours = await reports.settlementFor(owner, range);
    expect(ours.totals.transfersMinor).toBe(-400n);
    expect(ours.reconciliation.balanced).toBe(true);
  });

  it("refuses a looser lock on a locked pot before anyone signs", async () => {
    const now = BigInt(Math.floor(Date.now() / 1000));
    const day = 86_400n;
    const at = (s: bigint) => new Date(Number(s) * 1000);
    const vault = (lockUntil: Date | null, goalMinor: bigint | null) =>
      stellar.prepareVault(owner, {
        pot: "pos:emergency",
        lockUntil,
        goalMinor,
      });
    const loosened = /can only be made stricter until it opens/;

    // Locked for thirty days or until $500, holding $2.50.
    state.vault = { lock_until: now + 30n * day, goal: 50_000n * UNIT };
    state.potUnits = 250n * UNIT;
    await expect(vault(null, null)).rejects.toThrow(loosened);
    await expect(vault(at(now + 29n * day), 50_000n)).rejects.toThrow(loosened);
    await expect(vault(at(now + 30n * day), 100n)).rejects.toThrow(loosened);
    // A later date, a higher goal or no goal at all is stricter, so it is prepared.
    await expect(vault(at(now + 31n * day), 60_000n)).resolves.toEqual({
      xdr: `XDR:set_vault:${MERCHANT}`,
    });
    await expect(vault(at(now + 30n * day), null)).resolves.toBeTruthy();

    // A date lock with no goal may not gain one: that is a second way out.
    state.vault = { lock_until: now + 30n * day, goal: 0n };
    await expect(vault(at(now + 30n * day), 50_000n)).rejects.toThrow(loosened);

    // Once the pot is open, by its goal or its date, any lock goes.
    state.vault = { lock_until: now + 30n * day, goal: 100n * UNIT };
    await expect(vault(null, null)).resolves.toBeTruthy();
    state.vault = { lock_until: now - day, goal: 0n };
    await expect(vault(null, null)).resolves.toBeTruthy();

    // The sentence is the contract's own, should the chain refuse it instead.
    const rpc = await import("../src/server/modules/stellar/rpc");
    expect(
      rpc.simulationSentence(new Error("HostError: Error(Contract, #19)")),
    ).toMatch(loosened);

    state.vault = null;
    state.potUnits = 0n;
  });

  it("records a simulated bank withdrawal without touching the books", async () => {
    const gaian = await import("../src/server/modules/stellar/gaian.service");
    const payable = await bal(ledger.account.merchantPayable(owner));
    const cash = await bal(ledger.account.stellarUsdc());
    const done = await gaian.simulateOffRamp(owner, {
      target: "merchant_payable",
      amountMinor: 1000n,
      currency: "USD",
      bank: "Test Bank 0001",
    });
    expect(done.memo).toMatch(/^Simulated .*No money moved\.$/);
    expect(done.quote).toMatchObject({ receiveMinor: "1000", simulated: true });
    const [row] = await db
      .getDb()
      .select()
      .from(db.payouts)
      .where(eq(db.payouts.id, done.payoutId));
    expect(row).toMatchObject({
      status: "simulated",
      rail: "gaian",
      txHash: null,
    });
    // Nothing left the contract, so nothing may leave the books either.
    expect(await bal(ledger.account.merchantPayable(owner))).toBe(payable);
    expect(await bal(ledger.account.stellarUsdc())).toBe(cash);
    await expect(
      gaian.simulateOffRamp(owner, {
        target: "merchant_payable",
        amountMinor: payable + 1n,
        currency: "USD",
        bank: "x",
      }),
    ).rejects.toThrow(/cannot send/);
  });
});
