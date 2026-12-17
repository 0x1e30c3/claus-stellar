// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SignedTrade } from "../src/features/markets/swap";
import {
  FAUCET_SEND_UNITS,
  readFaucetTrade,
} from "../src/features/stellar/faucet";

// Test funds for the demo. The route is public, so the one thing it must
// never become is a relay for a transaction someone else wrote: the signed
// copy is held to the exact trade the faucet builds before it is sent.

const ME = "GAME7Q6O2X3D6P6N5RZ6LJ3B2Q6QX4O7YH2K5Q4C3Z6WQKZ3RK7W2ABC";
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC = `USDC:${ISSUER}`;
const XLM = 10_000_000n;

const trade = (over: Partial<SignedTrade> = {}): SignedTrade => ({
  source: ME,
  destination: ME,
  send: "native",
  receive: USDC,
  sendUnits: FAUCET_SEND_UNITS,
  minUnits: 100n * XLM,
  trustlines: [USDC],
  ...over,
});

describe("the faucet trade", () => {
  const wallet = { address: ME, usdc: USDC };

  it("accepts lumens into USDC, wallet to itself, the fixed amount", () => {
    expect(readFaucetTrade(trade(), wallet)).toEqual({ ok: true });
    expect(readFaucetTrade(trade({ trustlines: [] }), wallet)).toEqual({
      ok: true,
    });
  });

  it("refuses the other direction", () => {
    const r = readFaucetTrade(
      trade({ send: USDC, receive: "native", trustlines: [] }),
      wallet,
    );
    expect(r.ok).toBe(false);
  });

  it("refuses any other amount, more or less", () => {
    for (const sendUnits of [FAUCET_SEND_UNITS + 1n, FAUCET_SEND_UNITS - 1n])
      expect(readFaucetTrade(trade({ sendUnits }), wallet).ok).toBe(false);
  });

  it("refuses a trade to anyone else, or with no floor", () => {
    expect(readFaucetTrade(trade({ destination: ISSUER }), wallet).ok).toBe(
      false,
    );
    expect(readFaucetTrade(trade({ minUnits: 0n }), wallet).ok).toBe(false);
  });
});

const state = vi.hoisted(() => ({
  network: "testnet" as "testnet" | "mainnet",
  exists: true,
  xlm: 0n,
  trustline: false,
  decoded: null as unknown,
  calls: [] as string[],
}));

vi.mock("../src/server/modules/stellar/rpc", () => ({
  config: () => ({
    network: state.network,
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  }),
  walletHoldings: async () => ({
    exists: state.exists,
    xlmUnits: state.xlm,
    trustline: state.trustline,
    assetUnits: 0n,
    subentries: 0,
    sponsoring: 0,
    sponsored: 0,
    xlmSellingLiabilities: 0n,
  }),
  friendbot: async () => {
    state.calls.push("friendbot");
    state.exists = true;
    state.xlm = 10_000n * 10_000_000n;
  },
  dexQuote: async () => ({ units: 2_000n * 10_000_000n, path: [] }),
  preparePathPayment: async (input: { addTrustline: boolean }) => {
    state.calls.push(`build:${input.addTrustline ? "trust" : "plain"}`);
    return "UNSIGNED";
  },
  decodePathPayment: () => state.decoded,
  submit: async () => {
    state.calls.push("submit");
    return "HASH";
  },
  pathPaymentDelivered: async () => 1_990n * 10_000_000n,
}));

const service = () => import("../src/server/modules/stellar/faucet.service");

describe("prepareTestFunds / completeTestFunds", () => {
  beforeEach(() => {
    state.network = "testnet";
    state.exists = true;
    state.xlm = 10_000n * XLM;
    state.trustline = false;
    state.decoded = trade();
    state.calls = [];
  });

  it("creates a new account with Friendbot, then builds with a trustline", async () => {
    state.exists = false;
    state.xlm = 0n;
    const offer = await (await service()).prepareTestFunds(ME);
    expect(state.calls).toEqual(["friendbot", "build:trust"]);
    expect(offer.created).toBe(true);
    expect(BigInt(offer.minUnits)).toBe((2_000n * XLM * 97n) / 100n);
  });

  it("does not call Friendbot for an account that exists", async () => {
    state.trustline = true;
    const offer = await (await service()).prepareTestFunds(ME);
    expect(state.calls).toEqual(["build:plain"]);
    expect(offer.created).toBe(false);
  });

  it("says so when the wallet has too few lumens to trade", async () => {
    state.xlm = 500n * XLM;
    await expect((await service()).prepareTestFunds(ME)).rejects.toThrow(
      /fewer than 1 020/,
    );
    expect(state.calls).toEqual([]);
  });

  it("exists on testnet only", async () => {
    state.network = "mainnet";
    await expect((await service()).prepareTestFunds(ME)).rejects.toThrow(
      /testnet only/,
    );
    await expect(
      (await service()).completeTestFunds(ME, "SIGNED"),
    ).rejects.toThrow(/testnet only/);
  });

  it("sends the faucet trade and reports what arrived", async () => {
    const done = await (await service()).completeTestFunds(ME, "SIGNED");
    expect(state.calls).toEqual(["submit"]);
    expect(done.receivedUnits).toBe((1_990n * XLM).toString());
  });

  it("refuses anything else before it is sent", async () => {
    state.decoded = trade({ sendUnits: 9_000n * XLM });
    await expect(
      (await service()).completeTestFunds(ME, "SIGNED"),
    ).rejects.toThrow(/not the amount/);
    expect(state.calls).toEqual([]);
  });
});
