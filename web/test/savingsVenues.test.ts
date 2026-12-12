import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  scValToNative,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VENUES,
  measuredAprBps,
  type Venue,
} from "../src/features/savings/venues";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// Savings in more than one place. The registry and the measured rate are
// pure; the DeFindex vault and the Etherfuse bond then run through the real
// savings service against Postgres with only `rpc.ts` stubbed, so the checks
// on what was signed, the reading of what moved, the pots and their locks
// (counted across every venue) all run for real.

const ME = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
const THEM = "GBS43BF24ENNS3KPACUZVKK2VYPOZVBQO2CISGZ777RYGOPYC2FT6S3K";
const ROUTER = "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
const VAULT = "CBMVK2JK6NTOT2O4HNQAIQFJY232BHKGLIMXDVQVHIIZKDACXDFZDWHN";
const TEST_USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const USTRY = "USTRY:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4";
const USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const U = 10_000_000n; // one token in base units
const h = (n: number) => n.toString(16).padStart(64, "0");

describe("the venue registry", () => {
  it("offers three kinds on testnet, every id unique and every contract real-shaped", () => {
    for (const net of ["testnet", "mainnet"] as const) {
      const ids = DEFAULT_VENUES[net].map((v) => v.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const v of DEFAULT_VENUES[net]) {
        if (v.kind === "bond") {
          expect(v.contract).toMatch(/^[A-Z0-9]{1,12}:G[A-Z2-7]{55}$/);
          expect(v.restriction).toMatch(/US persons/);
        } else expect(v.contract).toMatch(/^C[A-Z2-7]{55}$/);
        expect(v.risks.length).toBeGreaterThan(0);
      }
    }
    expect(new Set(DEFAULT_VENUES.testnet.map((v) => v.kind))).toEqual(
      new Set(["blend", "defindex", "bond"]),
    );
  });

  it("has one testnet pool that takes the pots' own Circle USDC", () => {
    expect(
      DEFAULT_VENUES.testnet.some(
        (v) =>
          v.kind === "blend" &&
          v.asset ===
            "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      ),
    ).toBe(true);
  });
});

describe("a rate measured from a price", () => {
  const p = (day: string, price: bigint) => ({ day, price });
  it("annualises the change between the oldest and newest readings", () => {
    // +0.1% over 7 days → 0.1% × 365/7 ≈ 5.21%.
    expect(
      measuredAprBps([
        p("2026-12-08", 1_001_000_000_000n),
        p("2026-12-01", 1_000_000_000_000n),
      ]),
    ).toBe(521);
  });
  it("says nothing before a week, because a day annualised is noise", () => {
    expect(measuredAprBps([])).toBeNull();
    expect(
      measuredAprBps([p("2026-12-01", 100n), p("2026-12-04", 101n)]),
    ).toBeNull();
  });
});

const available = await postgresAvailable();

type Call = { source: string; contractId: string; fn: string; args: unknown[] };
type Pay = {
  source: string;
  trustlines: string[];
  send: string;
  sendUnits: bigint;
  receive: string;
  minUnits: bigint;
  destination: string;
};

const state = vi.hoisted(() => ({
  call: null as unknown as Call,
  pay: null as unknown as Pay,
  prepared: [] as { fn: string; args: unknown[] }[],
  paths: [] as Record<string, unknown>[],
  nextHash: "",
  events: new Map<string, unknown[]>(),
  delivered: 0n,
  testUsdc: 0n,
  usdc: 0n,
  dfShares: 0n,
  dfSupply: 1_000_000n * 10_000_000n,
  dfTotal: 1_000_000n * 10_000_000n,
  ustry: 0n,
  trustline: false,
  pots: ["emergency"] as string[],
  potUnits: 0n,
  vault: null as null | { lock_until: bigint; goal: bigint },
  venues: [] as unknown[],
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
      readAccount: ME,
      platformAddress: null,
      reflectorFx: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
      reflectorCex: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
      reflectorMaxAgeSeconds: 259200,
      blendPool: "",
      blendAsset: "",
      venues: state.venues,
    }),
    prepareInvoke: async (
      _source: string,
      _id: string,
      fn: string,
      args: unknown[],
    ) => {
      state.prepared.push({ fn, args });
      return `XDR:${fn}`;
    },
    simulateView: async (id: string, fn: string) => {
      if (id === "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2") {
        if (fn === "balances")
          return state.pots.map((pot) => ({
            target: ["Pot", pot],
            amount: state.potUnits,
          }));
        if (fn === "balance") return state.potUnits;
        if (fn === "vault") return state.vault;
        return null;
      }
      if (id === TEST_USDC && fn === "balance") return state.testUsdc;
      if (id === VAULT) {
        if (fn === "balance") return state.dfShares;
        if (fn === "total_supply") return state.dfSupply;
        if (fn === "fetch_total_managed_funds")
          return [{ asset: TEST_USDC, total_amount: state.dfTotal }];
      }
      return null;
    },
    decodeCall: () => state.call,
    submit: async () => state.nextHash,
    readTx: async () => ({ status: "SUCCESS", ledger: 100 }),
    eventsOfTx: async (_id: string, hash: string) =>
      state.events.get(hash) ?? [],
    assetStanding: async (_address: string, asset: string) =>
      asset === USTRY
        ? {
            exists: true,
            trustline: state.trustline,
            units: state.ustry,
            authorized: true,
          }
        : {
            exists: true,
            trustline: true,
            units: state.usdc,
            authorized: true,
          },
    // The book: USTRY sells at 1.08, buys at 1.09.
    dexQuote: async (from: string, units: bigint, _to: string) => ({
      units: from === USTRY ? (units * 108n) / 100n : (units * 100n) / 109n,
      path: [],
    }),
    issuerBondPrice: async () => null,
    preparePathPayment: async (input: Record<string, unknown>) => {
      state.paths.push(input);
      return "XDR:path";
    },
    decodePathPayment: () => state.pay,
    pathPaymentDelivered: async () => state.delivered,
  };
});

function venueOfKind(kind: Venue["kind"]): Venue {
  const v = DEFAULT_VENUES.testnet.find((x) => x.kind === kind);
  if (!v) throw new Error(`no ${kind} venue on testnet`);
  return v;
}
const DEFINDEX = venueOfKind("defindex");
const BOND = venueOfKind("bond");
const lastPrepared = () => {
  const p = state.prepared.at(-1);
  if (!p) throw new Error("nothing was prepared");
  return p;
};

const depositCall = (units: bigint, over: Partial<Call> = {}): Call => ({
  source: ME,
  contractId: VAULT,
  fn: "deposit",
  args: [[units], [units], ME, true],
  ...over,
});

describe.skipIf(!available)("savings in a vault and a bond (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let schema: typeof import("../src/server/db/schema");
  let savings: typeof import("../src/server/modules/stellar/savings/savings.service");
  let errors: typeof import("../src/server/modules/stellar/stellar.errors");
  let temp: IsolatedDb;
  const owner = "saver";

  beforeAll(async () => {
    state.venues = [DEFINDEX, BOND];
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    db = await import("../src/server/db/client");
    schema = await import("../src/server/db/schema");
    savings = await import(
      "../src/server/modules/stellar/savings/savings.service"
    );
    errors = await import("../src/server/modules/stellar/stellar.errors");
    await db
      .getDb()
      .insert(schema.stellarAccounts)
      .values({
        owner,
        address: ME,
        rulesHash: "x",
        activationTx: h(1),
      });
  }, 60_000);

  afterAll(async () => {
    delete process.env.CLAUS_ROUTER_CONTRACT_ID;
    await db?.closeDb();
    await temp?.dispose();
  });

  it("refuses a venue that is not on offer", async () => {
    await expect(savings.growView(owner, "nowhere")).rejects.toThrow(
      /not a savings option/,
    );
  });

  describe("DeFindex", () => {
    it("builds a deposit of exactly that amount, put to work at once", async () => {
      state.testUsdc = 500n * U;
      await savings.prepareGrow(owner, {
        venue: DEFINDEX.id,
        kind: "supply",
        amountMinor: 10_000n,
        pot: "pos:emergency",
      });
      const last = lastPrepared();
      expect(last.fn).toBe("deposit");
      expect(last.args).toHaveLength(4);
    });

    it("refuses a signed call that is not a deposit or withdrawal for this owner", async () => {
      for (const call of [
        depositCall(100n * U, { contractId: ROUTER }),
        depositCall(100n * U, { source: THEM }),
        depositCall(100n * U, { args: [[100n * U], [100n * U], THEM, true] }),
        depositCall(100n * U, { args: [[1n, 2n], [1n, 2n], ME, true] }),
        depositCall(100n * U, { fn: "rebalance" }),
      ]) {
        state.call = call;
        await expect(
          savings.completeGrow(owner, "signed", { venue: DEFINDEX.id }),
        ).rejects.toBeInstanceOf(errors.ChainMismatchError);
      }
    });

    it("records the shares the vault's own event says it minted, for the pot", async () => {
      state.call = depositCall(100n * U);
      state.nextHash = h(2);
      state.events.set(h(2), [
        {
          topics: ["DeFindexVault", "deposit"],
          data: {
            depositor: ME,
            amounts: [100n * U],
            df_tokens_minted: 100n * U,
          },
        },
      ]);
      const done = await savings.completeGrow(owner, "signed", {
        venue: DEFINDEX.id,
        pot: "pos:emergency",
      });
      expect(done).toMatchObject({ kind: "supply", amount: "100.00" });

      // The vault's total grows 2% against the same supply of shares.
      state.dfShares = 100n * U;
      state.dfTotal = (state.dfSupply * 102n) / 100n;
      const view = await savings.growView(owner, DEFINDEX.id);
      if (!view.available) throw new Error("off");
      expect(view).toMatchObject({
        valueMinor: "10200",
        earnedMinor: "200",
        aprSource: "measuring",
        aprBps: null,
      });
      expect(view.pots[0]).toMatchObject({
        pot: "pos:emergency",
        valueMinor: "10200",
        growingEverywhereMinor: "10200",
      });
    });

    it("withdraws by shares, with a floor, and no more than the pot holds", async () => {
      await savings.prepareGrow(owner, {
        venue: DEFINDEX.id,
        kind: "withdraw",
        amountMinor: 5_100n,
        pot: "pos:emergency",
      });
      expect(lastPrepared().fn).toBe("withdraw");
      const [shares, mins, from] = (lastPrepared().args as xdr.ScVal[]).map(
        (a) => scValToNative(a),
      );
      // 51 USDC at 1.02 a share is exactly 50 shares; the floor is 99.5% of 51.
      expect(shares).toBe(50n * U);
      expect(mins).toEqual([507_450_000n]);
      expect(from).toBe(ME);
      await expect(
        savings.prepareGrow(owner, {
          venue: DEFINDEX.id,
          kind: "withdraw",
          amountMinor: 20_000n,
          pot: "pos:emergency",
        }),
      ).rejects.toThrow(/more than this pot has here/);

      state.call = {
        source: ME,
        contractId: VAULT,
        fn: "withdraw",
        args: [101n * U, [0n], ME],
      };
      await expect(
        savings.completeGrow(owner, "signed", {
          venue: DEFINDEX.id,
          pot: "pos:emergency",
        }),
      ).rejects.toThrow(/more than this pot may give/);
    });

    it("keeps a pot's lock for its vault money, counting it toward the goal", async () => {
      state.potUnits = 100n * U;
      state.vault = { lock_until: 4_000_000_000n, goal: 1_000n * U };
      await expect(
        savings.prepareGrow(owner, {
          venue: DEFINDEX.id,
          kind: "withdraw",
          amountMinor: null,
          pot: "pos:emergency",
        }),
      ).rejects.toThrow(/locked/);
      const view = await savings.growView(owner, DEFINDEX.id);
      if (!view.available) throw new Error("off");
      // (100 in the pot + 102 in the vault) / 1000.
      expect(view.pots[0].progressBps).toBe(2_020);
      state.vault = null;
    });
  });

  describe("Etherfuse USTRY", () => {
    it("will not build a purchase until the owner says they may hold it", async () => {
      state.usdc = 200n * U;
      await expect(
        savings.prepareGrow(owner, {
          venue: BOND.id,
          kind: "supply",
          amountMinor: 10_900n,
        }),
      ).rejects.toThrow(/US persons/);
    });

    it("buys on the DEX with a 1% floor and a trustline first, and records the statement", async () => {
      await savings.prepareGrow(owner, {
        venue: BOND.id,
        kind: "supply",
        amountMinor: 10_900n,
        pot: "pos:emergency",
        eligible: true,
      });
      expect(state.paths.at(-1)).toMatchObject({
        source: ME,
        send: USDC,
        sendUnits: 109n * U,
        receive: USTRY,
        minUnits: 99n * U, // 100 quoted, less 1%
        addTrustline: true,
      });
      const said = await db
        .getDb()
        .select()
        .from(schema.auditLog)
        .where(
          (await import("drizzle-orm")).eq(
            schema.auditLog.action,
            "savings.eligible",
          ),
        );
      expect(said).toHaveLength(1);
    });

    it("refuses a trade that pays someone else or swaps something else", async () => {
      const good: Pay = {
        source: ME,
        trustlines: [USTRY],
        send: USDC,
        sendUnits: 109n * U,
        receive: USTRY,
        minUnits: 99n * U,
        destination: ME,
      };
      for (const pay of [
        { ...good, destination: THEM },
        { ...good, source: THEM },
        {
          ...good,
          receive:
            "EURC:GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
        },
        {
          ...good,
          trustlines: [
            "FOO:GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
          ],
        },
      ]) {
        state.pay = pay;
        await expect(
          savings.completeGrow(owner, "signed", { venue: BOND.id }),
        ).rejects.toBeInstanceOf(errors.ChainMismatchError);
      }
    });

    it("records what the trade actually delivered, from its result", async () => {
      state.pay = {
        source: ME,
        trustlines: [USTRY],
        send: USDC,
        sendUnits: 109n * U,
        receive: USTRY,
        minUnits: 99n * U,
        destination: ME,
      };
      state.nextHash = h(3);
      state.delivered = 1_000_123_456n; // 100.0123456 USTRY
      await savings.completeGrow(owner, "signed", {
        venue: BOND.id,
        pot: "pos:emergency",
      });
      state.ustry = 1_000_123_456n;
      state.trustline = true;
      const view = await savings.growView(owner, BOND.id);
      if (!view.available) throw new Error("off");
      // Sold now at 1.08: 108.01 against 109 paid, so the market says -0.99.
      expect(view).toMatchObject({
        valueMinor: "10801",
        principalMinor: "10900",
        earnedMinor: "-99",
      });
    });

    it("counts a pot's money in every venue toward its goal", async () => {
      const view = await savings.growView(owner, BOND.id);
      if (!view.available) throw new Error("off");
      // 102.00 in the vault + 108.01 in the bond.
      expect(view.pots[0].growingEverywhereMinor).toBe("21001");
    });

    it("sells by tokens, never more than the pot holds", async () => {
      await savings.prepareGrow(owner, {
        venue: BOND.id,
        kind: "withdraw",
        amountMinor: null,
        pot: "pos:emergency",
      });
      expect(state.paths.at(-1)).toMatchObject({
        send: USTRY,
        sendUnits: 1_000_123_456n,
        receive: USDC,
        addTrustline: false,
      });
    });
  });

  it("keeps every venue's price each day, used or not, so a rate can be measured", async () => {
    await savings.watchGrow();
    const rows = await db.getDb().select().from(schema.savingsPrices);
    expect(rows.map((r) => r.venue).sort()).toEqual(
      [DEFINDEX.contract, BOND.contract].sort(),
    );
  });

  it("puts every venue side by side, with the total", async () => {
    const o = await savings.savingsOverview(owner);
    if (!o.available) throw new Error("off");
    expect(o.venues.map((v) => v.id)).toEqual([DEFINDEX.id, BOND.id]);
    expect(o.totalMinor).toBe("21001");
  });
});

describe("reading back a signed trade", () => {
  it("knows a trustline then one strict send, and refuses anything more", async () => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    const { decodePathPayment } = await vi.importActual<
      typeof import("../src/server/modules/stellar/rpc")
    >("../src/server/modules/stellar/rpc");
    const me = Keypair.random().publicKey();
    const ustry = new Asset("USTRY", USTRY.split(":")[1]);
    const usdc = new Asset("USDC", USDC.split(":")[1]);
    const build = (extra = false) => {
      const b = new TransactionBuilder(new Account(me, "1"), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(Operation.changeTrust({ asset: ustry }))
        .addOperation(
          Operation.pathPaymentStrictSend({
            sendAsset: usdc,
            sendAmount: "109.0000000",
            destination: me,
            destAsset: ustry,
            destMin: "99.0000000",
          }),
        );
      if (extra)
        b.addOperation(
          Operation.payment({ destination: THEM, asset: usdc, amount: "1" }),
        );
      return b.setTimeout(30).build().toXDR();
    };
    expect(decodePathPayment(build())).toEqual({
      source: me,
      trustlines: [USTRY],
      send: USDC,
      sendUnits: 109n * U,
      receive: USTRY,
      minUnits: 99n * U,
      destination: me,
    });
    expect(() => decodePathPayment(build(true))).toThrow(/more than a trade/);
  });
});

describe("the faucet's transaction, and failures in words", () => {
  const issuer = Keypair.random();
  const me = Keypair.random().publicKey();
  const faucetTx = (pay: string, extra = false) => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    const usdc = new Asset("USDC", issuer.publicKey());
    const b = new TransactionBuilder(new Account(issuer.publicKey(), "1"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.changeTrust({ asset: usdc, source: me }))
      .addOperation(
        Operation.payment({ destination: pay, asset: usdc, amount: "1000" }),
      );
    if (extra)
      b.addOperation(
        Operation.payment({
          destination: THEM,
          asset: Asset.native(),
          amount: "5",
          source: me,
        }),
      );
    return b.setTimeout(30).build().toXDR();
  };

  it("lets through only trustlines and payments from the issuer to this wallet", async () => {
    const rpc = await vi.importActual<
      typeof import("../src/server/modules/stellar/rpc")
    >("../src/server/modules/stellar/rpc");
    const from = issuer.publicKey();
    expect(() => rpc.checkFaucet(faucetTx(me), me, from)).not.toThrow();
    // Paying anyone else, or anything more, is refused.
    expect(() => rpc.checkFaucet(faucetTx(THEM), me, from)).toThrow(
      /not the faucet/,
    );
    expect(() => rpc.checkFaucet(faucetTx(me, true), me, from)).toThrow(
      /not the faucet/,
    );
    // By default it is tied to Blend's real issuer: a look-alike is refused.
    expect(() => rpc.checkFaucet(faucetTx(me), me)).toThrow(/not the faucet/);
  });

  it("says why a trade failed, from Stellar's own result codes", async () => {
    const { failureSentence } = await vi.importActual<
      typeof import("../src/server/modules/stellar/rpc")
    >("../src/server/modules/stellar/rpc");
    const result = (tr: Record<string, unknown>, code = -1) => ({
      toXdrObject: () => ({ result: { code, results: [{ code: 0, tr }] } }),
    });
    expect(
      failureSentence(
        result({ type: 13, pathPaymentStrictSendResult: { code: -12 } }),
      ),
    ).toMatch(/price moved past the limit allowed/);
    expect(
      failureSentence(result({ type: 6, changeTrustResult: { code: -4 } })),
    ).toMatch(/0.5 XLM/);
    expect(failureSentence(result({}, -3))).toMatch(/expired/);
    expect(
      failureSentence(
        result({ type: 24, invokeHostFunctionResult: { code: -2 } }),
        ["trying to access contract data key outside of the footprint"],
      ),
    ).toMatch(/changed between building and sending/);
  });
});
