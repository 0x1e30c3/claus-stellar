import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// Grow end to end against a real Postgres (skipped when none is reachable).
// Only `rpc.ts` is stubbed, standing in for the Blend pool: the checks on
// what was signed, the reading of the pool's own event, the record of what
// went in and the arithmetic of what it earned all run for real.
const available = await postgresAvailable();

const ME = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
const THEM = "GBS43BF24ENNS3KPACUZVKK2VYPOZVBQO2CISGZ777RYGOPYC2FT6S3K";
const POOL = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF";
const ASSET = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const ROUTER = "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
const h = (n: number) => n.toString(16).padStart(64, "0");

type Call = { source: string; contractId: string; fn: string; args: unknown[] };

const state = vi.hoisted(() => ({
  call: null as unknown as Call,
  prepared: [] as { source: string; id: string; fn: string }[],
  nextHash: "",
  events: new Map<string, unknown[]>(),
  wallet: 0n,
  bTokens: 0n,
  bRate: 1_000_000_000_000n,
  blend: true,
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
      reflectorMaxAgeSeconds: 259200,
      blendPool: state.blend ? POOL : "",
      blendAsset: state.blend ? ASSET : "",
    }),
    prepareInvoke: async (source: string, id: string, fn: string) => {
      state.prepared.push({ source, id, fn });
      return `XDR:${fn}:${source}`;
    },
    simulateView: async (id: string, fn: string) => {
      if (id === ASSET && fn === "balance") return state.wallet;
      if (fn === "get_config") return { bstop_rate: 1_000_000 };
      if (fn === "get_positions")
        return { supply: { "3": state.bTokens }, collateral: {} };
      if (fn === "get_reserve")
        return {
          asset: ASSET,
          config: {
            index: 3,
            decimals: 7,
            util: 7_000_000,
            r_base: 5_000,
            r_one: 300_000,
            r_two: 1_000_000,
            r_three: 10_000_000,
            enabled: true,
          },
          data: {
            b_rate: state.bRate,
            d_rate: 1_000_000_000_000n,
            ir_mod: 10_000_000n,
            b_supply: 1_000_000_000n,
            d_supply: 500_000_000n,
          },
        };
      return null;
    },
    decodeCall: () => state.call,
    submit: async () => state.nextHash,
    readTx: async () => ({ status: "SUCCESS", ledger: 100 }),
    eventsOfTx: async (_id: string, hash: string) =>
      state.events.get(hash) ?? [],
  };
});

const submitCall = (
  requests: { address: string; amount: bigint; request_type: number }[],
  over: Partial<Call> = {},
  roles: [string, string, string] = [ME, ME, ME],
): Call => ({
  source: ME,
  contractId: POOL,
  fn: "submit",
  args: [...roles, requests],
  ...over,
});

const poolEvent = (hash: string, name: string, units: bigint, b: bigint) => ({
  contractId: POOL,
  txHash: hash,
  ledger: 100,
  id: `${hash}-1`,
  topics: [name, ASSET, ME],
  data: [units, b],
});

describe.skipIf(!available)("Grow with Blend (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let schema: typeof import("../src/server/db/schema");
  let grow: typeof import("../src/server/modules/stellar/blend.service");
  let errors: typeof import("../src/server/modules/stellar/stellar.errors");
  let temp: IsolatedDb;
  const owner = "saver";

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    db = await import("../src/server/db/client");
    schema = await import("../src/server/db/schema");
    grow = await import("../src/server/modules/stellar/blend.service");
    errors = await import("../src/server/modules/stellar/stellar.errors");
  }, 60_000);

  afterAll(async () => {
    delete process.env.CLAUS_ROUTER_CONTRACT_ID;
    await db?.closeDb();
    await temp?.dispose();
  });

  it("asks the owner to turn the rail on before anything else", async () => {
    await expect(grow.growView(owner)).rejects.toBeInstanceOf(
      errors.NotActivatedError,
    );
    await db
      .getDb()
      .insert(schema.stellarAccounts)
      .values({
        owner,
        address: ME,
        rulesHash: "x",
        activationTx: h(1),
      });
  });

  it("says it is off, rather than failing, when no pool is set", async () => {
    state.blend = false;
    expect(await grow.growView(owner)).toEqual({
      available: false,
      reason: expect.stringContaining("BLEND_POOL_ID"),
    });
    state.blend = true;
  });

  it("will not build a supply the wallet cannot pay for", async () => {
    state.wallet = 50n * 10_000_000n;
    await expect(
      grow.prepareGrow(owner, { kind: "supply", amountMinor: 10_000n }),
    ).rejects.toThrow(/does not hold that much/);
  });

  it("builds the supply for the owner's own wallet to sign, at the pool", async () => {
    state.wallet = 500n * 10_000_000n;
    const { xdr } = await grow.prepareGrow(owner, {
      kind: "supply",
      amountMinor: 10_000n,
    });
    expect(xdr).toBe(`XDR:submit:${ME}`);
    expect(state.prepared.at(-1)).toEqual({
      source: ME,
      id: POOL,
      fn: "submit",
    });
  });

  it("refuses a signed transaction that is not the one it built", async () => {
    const ok = { address: ASSET, amount: 1_000_000_000n, request_type: 0 };
    const tampered: Call[] = [
      submitCall([ok], { contractId: ROUTER }),
      submitCall([ok], { fn: "flash_loan" }),
      submitCall([ok], { source: THEM }),
      submitCall([ok], {}, [ME, ME, THEM]), // pays someone else
      submitCall([ok], {}, [THEM, ME, ME]), // position in someone else's name
      submitCall([{ ...ok, request_type: 4 }]), // a borrow
      submitCall([{ ...ok, address: ROUTER }]),
      submitCall([ok, ok]),
    ];
    for (const call of tampered) {
      state.call = call;
      await expect(grow.completeGrow(owner, "signed")).rejects.toBeInstanceOf(
        errors.ChainMismatchError,
      );
    }
  });

  it("records the supply the pool reported, and shows it earning", async () => {
    state.call = submitCall([
      { address: ASSET, amount: 1_000_000_000n, request_type: 0 },
    ]);
    state.nextHash = h(2);
    state.events.set(h(2), [
      poolEvent(h(2), "supply", 1_000_000_000n, 1_000_000_000n),
    ]);
    const done = await grow.completeGrow(owner, "signed");
    expect(done).toMatchObject({
      hash: h(2),
      kind: "supply",
      amount: "100.00",
    });

    // The same transaction sent again records nothing new.
    await grow.completeGrow(owner, "signed");

    // A month on, the pool's b_rate has grown 1.5%.
    state.bTokens = 1_000_000_000n;
    state.bRate = 1_015_000_000_000n;
    const view = await grow.growView(owner);
    if (!view.available) throw new Error("Grow should be on");
    expect(view).toMatchObject({
      valueMinor: "10150",
      principalMinor: "10000",
      earnedMinor: "150",
      sameAsset: false,
    });
    expect(view.moves).toHaveLength(1);
    expect(view.aprBps).toBeGreaterThan(0);
  });

  it("records a full withdrawal at what the pool paid out, interest included", async () => {
    state.call = submitCall([
      { address: ASSET, amount: (1n << 127n) - 1n, request_type: 1 },
    ]);
    state.nextHash = h(3);
    state.events.set(h(3), [
      poolEvent(h(3), "withdraw", 1_015_000_000n, 1_000_000_000n),
    ]);
    const done = await grow.completeGrow(owner, "signed");
    expect(done).toMatchObject({ kind: "withdraw", amount: "101.50" });

    state.bTokens = 0n;
    const view = await grow.growView(owner);
    if (!view.available) throw new Error("Grow should be on");
    expect(view).toMatchObject({ valueMinor: "0", earnedMinor: "150" });
  });

  it("records nothing when the pool reports no move for this owner", async () => {
    state.call = submitCall([
      { address: ASSET, amount: 1_000_000n, request_type: 0 },
    ]);
    state.nextHash = h(4);
    state.events.set(h(4), [
      {
        ...poolEvent(h(4), "supply", 1_000_000n, 1n),
        topics: ["supply", ASSET, THEM],
      },
    ]);
    await expect(grow.completeGrow(owner, "signed")).rejects.toBeInstanceOf(
      errors.ChainMismatchError,
    );
    const view = await grow.growView(owner);
    if (!view.available) throw new Error("Grow should be on");
    expect(view.moves).toHaveLength(2);
  });

  it("reads a pool's error numbers as the pool's, not claus_router's", async () => {
    const rpc = await import("../src/server/modules/stellar/rpc");
    const missingTrustline = new Error("HostError: Error(Contract, #13)");
    expect(rpc.simulationSentence(missingTrustline, POOL)).toMatch(/trustline/);
    // The same number from claus_router is its own error.
    expect(rpc.simulationSentence(missingTrustline, ROUTER)).toMatch(
      /payment id/,
    );
    expect(
      rpc.simulationSentence(new Error("Error(Contract, #1217)"), POOL),
    ).toMatch(/nothing of yours/);
  });
});
