import { describe, expect, it } from "vitest";
import {
  candles,
  changeBps,
  extent,
  history,
  levels,
  marketSlug,
  parseMarketSlug,
  ratioE7,
  spreadBps,
  summarise,
  trades,
  units,
} from "../src/features/markets/book";

// A market's detail is Horizon's and Reflector's own answers, turned into
// integers. The figures below are what testnet answered on 2026-12-12.

describe("reading Horizon's numbers", () => {
  it("reads a 7-decimal amount exactly, and refuses what is not one", () => {
    expect(units("50785.1606926")).toBe(507_851_606_926n);
    expect(units("20")).toBe(200_000_000n);
    expect(() => units("1e5")).toThrow();
    expect(() => units("-1")).toThrow();
  });

  it("takes the exact fraction, not the rounded string", () => {
    // 0.1079460 was written by Horizon from {n: 53973, d: 500000}.
    expect(ratioE7({ n: 53973, d: 500000 })).toBe(1_079_460n);
    expect(ratioE7({ n: "2788664532", d: "1165933188" })).toBe(23_917_875n);
    expect(() => ratioE7({ n: 0, d: 1 })).toThrow();
  });
});

describe("the order book", () => {
  it("turns a bid's amount back into the base asset at its own price", () => {
    // A bid of 50 785.16 USDC at 0.108 USDC per XLM is 470 232.97 XLM.
    const [best] = levels("bids", [
      { price_r: { n: 27, d: 250 }, amount: "50785.1606926" },
    ]);
    expect(best.priceE7).toBe("1080000");
    expect(best.baseUnits).toBe("4702329693759");
  });

  it("leaves an ask's amount alone, it is already the base", () => {
    const [best] = levels("asks", [
      { price_r: { n: 297, d: 2500 }, amount: "1528.3053755" },
    ]);
    expect(best.baseUnits).toBe("15283053755");
  });

  it("adds depth from the best price outwards", () => {
    const ls = levels("asks", [
      { price_r: { n: 1, d: 10 }, amount: "10" },
      { price_r: { n: 2, d: 10 }, amount: "5" },
      { price_r: { n: 3, d: 10 }, amount: "1" },
    ]);
    expect(ls.map((l) => l.depthUnits)).toEqual([
      "100000000",
      "150000000",
      "160000000",
    ]);
  });

  it("measures the spread against the ask, and refuses a crossed book", () => {
    expect(spreadBps(1_080_000n, 1_188_000n)).toBe(909n);
    expect(spreadBps(2n, 1n)).toBeNull();
    expect(spreadBps(0n, 1n)).toBeNull();
  });
});

describe("trades and candles", () => {
  it("names the side the taker took", () => {
    const [sold, bought] = trades([
      {
        id: "a",
        ledger_close_time: "2026-12-12T05:19:21Z",
        base_amount: "50.0000000",
        counter_amount: "119.5889897",
        base_is_seller: false,
        price: { n: "1195889897", d: "500000000" },
      },
      {
        id: "b",
        ledger_close_time: "2026-12-12T04:03:06Z",
        base_amount: "18.0380000",
        counter_amount: "20.0000000",
        base_is_seller: true,
      },
    ]);
    expect(sold.side).toBe("sell");
    expect(sold.priceE7).toBe("23917797");
    expect(bought.side).toBe("buy");
    // Without a fraction, counter over base: 20 / 18.038.
    expect(bought.priceE7).toBe("11087703");
  });

  const hour = (t: number, o: number, h: number, l: number, c: number) => ({
    timestamp: String(t * 1000),
    trade_count: "2",
    base_volume: "10.0000000",
    counter_volume: "1.0000000",
    open_r: { n: o, d: 100 },
    high_r: { n: h, d: 100 },
    low_r: { n: l, d: 100 },
    close_r: { n: c, d: 100 },
  });

  it("orders candles oldest first and adds the day up", () => {
    const cs = candles([hour(7200, 12, 14, 11, 13), hour(3600, 10, 12, 9, 12)]);
    expect(cs.map((c) => c.t)).toEqual([3600, 7200]);
    const day = summarise(cs);
    expect(day.highE7).toBe("1400000");
    expect(day.lowE7).toBe("900000");
    expect(day.baseUnits).toBe("200000000");
    expect(day.trades).toBe(4);
    // First open 0.10 to last close 0.13: +30%.
    expect(day.changeBps).toBe("3000");
  });

  it("says nothing about a day without trades", () => {
    expect(summarise([])).toEqual({
      highE7: null,
      lowE7: null,
      baseUnits: "0",
      trades: 0,
      changeBps: null,
    });
  });
});

describe("an oracle's history", () => {
  it("draws a point the feed reported twice only once", () => {
    const h = history([
      { t: 300, priceE7: "2" },
      { t: 0, priceE7: "1" },
      { t: 300, priceE7: "2" },
    ]);
    expect(h.map((p) => p.t)).toEqual([0, 300]);
  });

  it("rounds a change toward zero rather than inventing a basis point", () => {
    expect(changeBps(10_855_000n, 10_820_000n)).toBe(-32n);
    expect(changeBps(0n, 1n)).toBeNull();
  });

  it("finds the range, and says nothing of an empty run", () => {
    expect(
      extent([
        { t: 0, priceE7: "5" },
        { t: 1, priceE7: "9" },
        { t: 2, priceE7: "3" },
      ]),
    ).toEqual({ highE7: "9", lowE7: "3" });
    expect(extent([])).toBeNull();
  });
});

describe("a market's address", () => {
  it("round-trips, and refuses anything it did not write", () => {
    expect(parseMarketSlug(marketSlug("crypto", "BTC"))).toEqual({
      source: "crypto",
      code: "BTC",
    });
    for (const bad of ["btc", "dex-", "dex-xlm", "evil-XLM", "fx-EUR/x", ""])
      expect(parseMarketSlug(bad)).toBeNull();
  });
});
