import { describe, expect, it } from "vitest";
import {
  FEE_HEADROOM,
  legs,
  minOut,
  readSignedTrade,
  type SignedTrade,
  spendableXlm,
  xlmPriceE7,
} from "../src/features/markets/swap";

// The rules of a swap, which the screen, the service and the live test all
// use. The figures in the last group are the round trip testnet filled on
// 2026-12-12 (test/swapLive.test.ts).

const ME = "GME";
const USDC = "USDC:GISSUER";
const XLM = 10_000_000n;

describe("the floor on what comes back", () => {
  it("is the quote less the slippage, rounded down", () => {
    expect(minOut(1_195_153_767n, 100)).toBe(1_183_202_229n);
    expect(minOut(1_000n, 50)).toBe(995n);
    expect(minOut(0n, 100)).toBe(0n);
  });

  it("refuses a slippage that would allow anything", () => {
    expect(() => minOut(100n, 10_000)).toThrow();
    expect(() => minOut(100n, -1)).toThrow();
  });
});

describe("what a wallet can spend", () => {
  it("keeps Stellar's reserve and a little for the fee", () => {
    // A fresh account with one trustline: (2 + 1) × 0.5 XLM locked.
    const free = spendableXlm({ balance: 10_000n * XLM, subentries: 1 });
    expect(free).toBe(10_000n * XLM - 15n * (XLM / 10n) - FEE_HEADROOM);
  });

  it("counts sponsorships and lumens promised to open offers", () => {
    expect(
      spendableXlm({
        balance: 100n * XLM,
        subentries: 2,
        sponsoring: 1,
        sponsored: 1,
        sellingLiabilities: 10n * XLM,
      }),
    ).toBe(100n * XLM - 2n * XLM - 10n * XLM - FEE_HEADROOM);
  });

  it("is never negative", () => {
    expect(spendableXlm({ balance: XLM, subentries: 4 })).toBe(0n);
  });
});

describe("prices and sides", () => {
  it("prices a lumen in dollars whichever way the trade went", () => {
    // Sold 50 XLM for 119.5153767 USDC; bought 540.6446743 XLM with 59.7576883.
    expect(xlmPriceE7("sell", 50n * XLM, 1_195_153_767n)).toBe(23_903_075n);
    expect(xlmPriceE7("buy", 597_576_883n, 5_406_446_743n)).toBe(1_105_304n);
    expect(xlmPriceE7("buy", 0n, 1n)).toBeNull();
  });

  it("buys lumens with USDC and sells them for it", () => {
    expect(legs("buy", USDC)).toEqual({ send: USDC, receive: "native" });
    expect(legs("sell", USDC)).toEqual({ send: "native", receive: USDC });
  });
});

describe("a signed trade", () => {
  const sell: SignedTrade = {
    source: ME,
    destination: ME,
    send: "native",
    receive: USDC,
    sendUnits: 50n * XLM,
    minUnits: 1n,
    trustlines: [USDC],
  };
  const read = (t: Partial<SignedTrade>) =>
    readSignedTrade({ ...sell, ...t }, { address: ME, usdc: USDC });

  it("is accepted as the side it is", () => {
    expect(read({})).toEqual({ ok: true, side: "sell" });
    expect(read({ send: USDC, receive: "native", trustlines: [] })).toEqual({
      ok: true,
      side: "buy",
    });
  });

  it("must pay the owner's own wallet, from it", () => {
    expect(read({ destination: "GSOMEONE" }).ok).toBe(false);
    expect(read({ source: "GSOMEONE" }).ok).toBe(false);
  });

  it("must be USDC and lumens, not any other pair", () => {
    expect(read({ receive: "USTRY:GISSUER" }).ok).toBe(false);
    expect(read({ send: USDC, receive: USDC }).ok).toBe(false);
  });

  it("must carry a floor, or it could fill at any price", () => {
    expect(read({ minUnits: 0n })).toEqual({
      ok: false,
      reason: expect.stringMatching(/no floor/),
    });
  });

  it("may add only the trustline for what it receives", () => {
    expect(read({ trustlines: ["EVIL:GISSUER"] }).ok).toBe(false);
  });
});
