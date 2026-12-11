import {
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { DEFAULT_VENUES } from "../src/features/savings/venues";

// The savings adapters against the live testnet. Opt-in (LIVE_STELLAR=1):
// it uses the network, a throwaway key from friendbot, and takes a minute.
// Nothing here is stubbed: the reads, the quotes, the transactions built
// for a wallet, what the venues answer.
const LIVE = process.env.LIVE_STELLAR === "1";
/** Read-only on mainnet: simulations and quotes, nothing signed or sent. */
const MAINNET = process.env.LIVE_STELLAR === "mainnet";
const ROUTER = "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";

describe.skipIf(!LIVE)("savings venues, live on testnet", () => {
  const me = Keypair.random();

  it("reads every venue's position for a fresh account", async () => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_NETWORK = "testnet";
    const fb = await fetch(
      `https://friendbot.stellar.org/?addr=${me.publicKey()}`,
    );
    expect(fb.ok).toBe(true);
    process.env.STELLAR_READ_ACCOUNT = me.publicKey();
    const { blend } = await import(
      "../src/server/modules/stellar/savings/blend"
    );
    const { defindex } = await import(
      "../src/server/modules/stellar/savings/defindex"
    );
    const { bond } = await import("../src/server/modules/stellar/savings/bond");
    const adapters = { blend, defindex, bond };
    for (const v of DEFAULT_VENUES.testnet) {
      const pos = await adapters[v.kind].position(v, me.publicKey());
      console.log(v.id, {
        shares: pos.shares,
        worthOf1e7: pos.worth(10_000_000n),
        aprBps: pos.aprBps,
        utilizationBps: pos.utilizationBps,
        cashUnits: pos.cashUnits,
        priceE12: pos.priceE12,
        supplyOpen: pos.supplyOpen,
        notes: pos.notes,
      });
      expect(pos.shares).toBe(0n);
    }
  }, 120_000);
});

const CIRCLE_USDC = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);

describe.skipIf(!LIVE)("real round trips with Circle USDC", () => {
  const me = Keypair.random();
  const at = me.publicKey();
  const sign = (x: string) => {
    const tx = TransactionBuilder.fromXDR(x, Networks.TESTNET);
    tx.sign(me);
    return tx.toXDR();
  };
  const byId = (id: string) => {
    const v = DEFAULT_VENUES.testnet.find((x) => x.id === id);
    if (!v) throw new Error(id);
    return v;
  };

  it("gets the wallet 100 XLM worth of Circle USDC on the testnet DEX", async () => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_NETWORK = "testnet";
    process.env.STELLAR_READ_ACCOUNT = at;
    expect((await fetch(`https://friendbot.stellar.org/?addr=${at}`)).ok).toBe(
      true,
    );
    const server = new rpc.Server("https://soroban-testnet.stellar.org");
    const account = await server.getAccount(at);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.changeTrust({ asset: CIRCLE_USDC }))
      .addOperation(
        Operation.pathPaymentStrictSend({
          sendAsset: Asset.native(),
          sendAmount: "100",
          destination: at,
          destAsset: CIRCLE_USDC,
          destMin: "1",
        }),
      )
      .setTimeout(60)
      .build();
    const { submit, assetStanding } = await import(
      "../src/server/modules/stellar/rpc"
    );
    await submit(sign(tx.toXDR()));
    const usdc = await assetStanding(at, `USDC:${CIRCLE_USDC.getIssuer()}`);
    console.log("USDC in wallet", usdc.units);
    expect(usdc.units).toBeGreaterThan(50n * 10_000_000n);
  }, 120_000);

  it("buys USTRY and sells it back, recording what the trades delivered", async () => {
    const { bond } = await import("../src/server/modules/stellar/savings/bond");
    const v = byId("ustry");
    const buy = await bond.prepareSupply(v, at, 20n * 10_000_000n);
    const signed = sign(buy);
    expect(bond.asked(v, at, signed)).toEqual({
      kind: "supply",
      units: 20n * 10_000_000n,
    });
    const bought = await bond.complete(v, at, signed);
    console.log("bought", bought);
    expect(bought.moved.shares).toBeGreaterThan(0n);
    const pos = await bond.position(v, at);
    expect(pos.shares).toBe(bought.moved.shares);
    console.log("worth now", pos.worth(pos.shares));

    const sell = await bond.prepareWithdraw(
      v,
      at,
      { units: null, maxShares: pos.shares, whole: false },
      pos,
    );
    const sold = await bond.complete(v, at, sign(sell));
    console.log("sold", sold);
    expect(sold.moved.kind).toBe("withdraw");
    expect(sold.moved.shares).toBe(pos.shares);
    expect(sold.moved.units).toBeGreaterThan(0n);
    expect((await bond.position(v, at)).shares).toBe(0n);
  }, 180_000);

  it("lends in Blend Regional and takes it all back, from the pool's own events", async () => {
    const { blend } = await import(
      "../src/server/modules/stellar/savings/blend"
    );
    const v = byId("blend-regional");
    const supply = sign(await blend.prepareSupply(v, at, 20n * 10_000_000n));
    expect(blend.asked(v, at, supply)).toEqual({
      kind: "supply",
      units: 20n * 10_000_000n,
    });
    const lent = await blend.complete(v, at, supply);
    console.log("lent", lent);
    expect(lent.moved.units).toBe(20n * 10_000_000n);
    const pos = await blend.position(v, at);
    expect(pos.shares).toBe(lent.moved.shares);
    // Let a ledger or two pass: the pool updates its emissions on the next
    // touch, and a withdrawal simulated in the deposit's own ledger misses it.
    await new Promise((r) => setTimeout(r, 12_000));

    const back = sign(
      await blend.prepareWithdraw(
        v,
        at,
        { units: null, maxShares: pos.shares, whole: true },
        pos,
      ),
    );
    expect(blend.asked(v, at, back)).toEqual({
      kind: "withdraw",
      everything: true,
    });
    const took = await blend.complete(v, at, back);
    console.log("took back", took);
    expect(took.moved.shares).toBe(pos.shares);
    expect(took.moved.units).toBeGreaterThanOrEqual(20n * 10_000_000n - 1n);
    expect((await blend.position(v, at)).shares).toBe(0n);
  }, 180_000);
});

describe.skipIf(!LIVE)("real round trips with Blend's test USDC", () => {
  const me = Keypair.random();
  const at = me.publicKey();
  const sign = (x: string) => {
    const tx = TransactionBuilder.fromXDR(x, Networks.TESTNET);
    tx.sign(me);
    return tx.toXDR();
  };
  const byId = (id: string) => {
    const v = DEFAULT_VENUES.testnet.find((x) => x.id === id);
    if (!v) throw new Error(id);
    return v;
  };
  const pause = () => new Promise((r) => setTimeout(r, 12_000));

  it("gets 1000 test USDC from Blend's faucet", async () => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_NETWORK = "testnet";
    process.env.STELLAR_READ_ACCOUNT = at;
    expect((await fetch(`https://friendbot.stellar.org/?addr=${at}`)).ok).toBe(
      true,
    );
    const { blendFaucet, checkFaucet, submit, assetStanding } = await import(
      "../src/server/modules/stellar/rpc"
    );
    const signed = sign(await blendFaucet(at));
    checkFaucet(signed, at);
    await submit(signed);
    const held = await assetStanding(
      at,
      "USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
    );
    expect(held.units).toBe(1000n * 10_000_000n);
  }, 120_000);

  it("deposits in the DeFindex vault and withdraws by shares, from the vault's own events", async () => {
    const { defindex } = await import(
      "../src/server/modules/stellar/savings/defindex"
    );
    const v = byId("defindex-usdc");
    const dep = sign(await defindex.prepareSupply(v, at, 50n * 10_000_000n));
    expect(defindex.asked(v, at, dep)).toEqual({
      kind: "supply",
      units: 50n * 10_000_000n,
    });
    const put = await defindex.complete(v, at, dep);
    console.log("deposited", put);
    expect(put.moved.units).toBe(50n * 10_000_000n);
    const pos = await defindex.position(v, at);
    expect(pos.shares).toBe(put.moved.shares);
    console.log("worth", pos.worth(pos.shares));

    await pause();
    const half = pos.shares / 2n;
    const out = sign(
      await defindex.prepareWithdraw(
        v,
        at,
        { units: pos.worth(half), maxShares: pos.shares, whole: false },
        pos,
      ),
    );
    const asked = defindex.asked(v, at, out);
    console.log("asked", asked);
    const took = await defindex.complete(v, at, out);
    console.log("withdrew", took);
    expect(took.moved.kind).toBe("withdraw");
    expect(took.moved.units).toBeGreaterThan(24n * 10_000_000n);
    const after = await defindex.position(v, at);
    expect(after.shares).toBe(pos.shares - took.moved.shares);
  }, 240_000);

  it("lends in Blend TestnetV2 and takes it back", async () => {
    const { blend } = await import(
      "../src/server/modules/stellar/savings/blend"
    );
    const v = byId("blend-testnet");
    const lent = await blend.complete(
      v,
      at,
      sign(await blend.prepareSupply(v, at, 30n * 10_000_000n)),
    );
    console.log("lent", lent);
    const pos = await blend.position(v, at);
    expect(pos.shares).toBe(lent.moved.shares);
    await pause();
    const took = await blend.complete(
      v,
      at,
      sign(
        await blend.prepareWithdraw(
          v,
          at,
          { units: null, maxShares: pos.shares, whole: true },
          pos,
        ),
      ),
    );
    console.log("took", took);
    expect((await blend.position(v, at)).shares).toBe(0n);
  }, 240_000);
});

describe.skipIf(!MAINNET)("mainnet, read-only", () => {
  const MAINNET_USDC =
    "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  let holder = "";

  it("finds a public account holding Circle USDC to simulate from", async () => {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_NETWORK = "mainnet";
    process.env.STELLAR_RPC_URL ??= "https://mainnet.sorobanrpc.com";
    const res = await fetch(
      `https://horizon.stellar.org/accounts?asset=${MAINNET_USDC}&limit=200`,
    );
    const body = (await res.json()) as {
      _embedded: {
        records: {
          id: string;
          balances: {
            asset_code?: string;
            asset_issuer?: string;
            balance: string;
          }[];
        }[];
      };
    };
    for (const a of body._embedded.records) {
      const usdc = a.balances.find(
        (b) =>
          b.asset_code === "USDC" &&
          b.asset_issuer === MAINNET_USDC.split(":")[1],
      );
      if (usdc && Number(usdc.balance) >= 20) {
        holder = a.id;
        break;
      }
    }
    expect(holder).toMatch(/^G/);
    process.env.STELLAR_READ_ACCOUNT = holder;
  }, 60_000);

  it("reads every mainnet venue, and the issuer's own bond price", async () => {
    const { blend } = await import(
      "../src/server/modules/stellar/savings/blend"
    );
    const { bond } = await import("../src/server/modules/stellar/savings/bond");
    for (const v of DEFAULT_VENUES.mainnet) {
      const pos = await (v.kind === "blend" ? blend : bond).position(v, holder);
      console.log(v.id, {
        oneTokenWorth: pos.worth(10_000_000n),
        aprBps: pos.aprBps,
        utilizationBps: pos.utilizationBps,
        cashUnits: pos.cashUnits,
        priceE12: pos.priceE12,
        supplyOpen: pos.supplyOpen,
        notes: pos.notes,
      });
      expect(pos.supplyOpen).toBe(true);
      if (v.kind === "bond") expect(pos.priceE12).toBeGreaterThan(10n ** 12n);
      if (v.kind === "blend") expect(pos.aprBps).not.toBeNull();
    }
  }, 120_000);

  it("would accept a real 10 USDC deposit in Blend Fixed v2.1 (simulated, not signed)", async () => {
    const { blend } = await import(
      "../src/server/modules/stellar/savings/blend"
    );
    const v = DEFAULT_VENUES.mainnet.find((x) => x.kind === "blend");
    if (!v) throw new Error("no mainnet pool");
    // prepareInvoke simulates against mainnet and throws if the pool refuses.
    const xdr = await blend.prepareSupply(v, holder, 10n * 10_000_000n);
    expect(xdr.length).toBeGreaterThan(100);
  }, 120_000);

  it("would buy USTRY on the mainnet DEX within its 1% floor (built, not signed)", async () => {
    const { bond } = await import("../src/server/modules/stellar/savings/bond");
    const { decodePathPayment, dexQuote } = await import(
      "../src/server/modules/stellar/rpc"
    );
    const v = DEFAULT_VENUES.mainnet.find((x) => x.kind === "bond");
    if (!v) throw new Error("no mainnet bond");
    const quote = await dexQuote(v.asset, 10n * 10_000_000n, v.contract);
    console.log("10 USDC buys USTRY", quote);
    const pay = decodePathPayment(
      await bond.prepareSupply(v, holder, 10n * 10_000_000n),
    );
    expect(pay.receive).toBe(v.contract);
    expect(pay.minUnits).toBeGreaterThan(0n);
  }, 120_000);
});
