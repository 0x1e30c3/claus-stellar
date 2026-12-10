import { describe, expect, it, vi } from "vitest";
import {
  FX_CURRENCIES,
  fxLine,
  isStale,
  localToUsdCents,
  usdCentsToLocal,
} from "../src/features/stellar/fx";

// Prices exactly as Reflector's testnet FX feed returned them on
// 2026-12-09 (scripts/stellar/reflector-probe.mjs): decimals 14, USD per
// one unit of the local currency.
const D = 14;
const EUR = 108_679_057_827_918n; // $1.0868 per euro
const MXN = 5_040_434_609_385n; // $0.0504 per peso
const ARS = 61_697_348_503n; // $0.000617 per Argentine peso
const BRL = 17_499_988_222_608n;
const TS = 1_796_819_700;

vi.mock("../src/server/modules/stellar/rpc", () => ({
  simulateView: vi.fn(async (_id: string, fn: string) => {
    if (fn === "decimals") return 14;
    return feed.next;
  }),
}));
const feed = vi.hoisted(() => ({ next: null as unknown }));

describe("local prices in US cents", () => {
  it("converts at the oracle's rate, rounding half up", () => {
    expect(localToUsdCents(10_000n, EUR, D)).toBe(10_868n); // €100.00 → $108.68
    expect(localToUsdCents(125_000n, MXN, D)).toBe(6_301n); // 1,250.00 MXN → $63.01
    expect(localToUsdCents(10_000_000n, ARS, D)).toBe(6_170n); // 100,000 ARS → $61.70
    expect(localToUsdCents(1_000n, BRL, D)).toBe(175n); // R$10.00 → $1.75
  });

  it("rounds a half cent up and less than half down", () => {
    // price 0.5 USD/unit → 1 local cent = 0.5 US cent
    expect(localToUsdCents(1n, 50_000_000_000_000n, D)).toBe(1n);
    expect(localToUsdCents(1n, 49_999_999_999_999n, D)).toBe(0n);
  });

  it("goes the other way for an off-ramp quote, and round-trips within a cent", () => {
    expect(usdCentsToLocal(10_868n, EUR, D)).toBe(10_000n); // $108.68 → €100.00
    expect(usdCentsToLocal(10_000n, MXN, D)).toBe(198_396n); // $100 → 1,983.96 MXN (1983.9558… rounds up)
    for (const cents of [1n, 99n, 2_500n, 1_000_000n]) {
      const back = localToUsdCents(usdCentsToLocal(cents, BRL, D), BRL, D);
      expect(back - cents <= 1n && cents - back <= 1n).toBe(true);
    }
  });

  it("refuses what is not a price", () => {
    expect(() => localToUsdCents(-1n, EUR, D)).toThrow();
    expect(() => localToUsdCents(100n, 0n, D)).toThrow(/no usable price/);
  });

  it("offers only the currencies the feed actually serves", () => {
    expect(FX_CURRENCIES).toEqual([
      "EUR",
      "GBP",
      "CHF",
      "CAD",
      "MXN",
      "ARS",
      "BRL",
      "THB",
    ]);
    expect(FX_CURRENCIES as readonly string[]).not.toContain("IDR");
  });

  it("calls a price stale when it is old or from the future", () => {
    expect(isStale(TS, TS + 243, 3600)).toBe(false);
    expect(isStale(TS, TS + 3601, 3600)).toBe(true);
    expect(isStale(TS + 600, TS, 3600)).toBe(true);
  });

  it("says both figures and when the rate is from", () => {
    expect(
      fxLine(
        {
          currency: "MXN",
          amountLocal: "1250.00",
          price: MXN.toString(),
          decimals: D,
          timestamp: TS,
          oracle: "C",
        },
        "6301",
      ),
    ).toBe("1,250.00 MXN ≈ $63.01 · Reflector rate at 12:35 UTC, 9 Dec");
  });
});

describe("converting an invoice's lines", async () => {
  const { convertLines, LocalPriceError } = await import(
    "../src/server/modules/stellar/fx.service"
  );

  it("converts each line at one quote and keeps what was typed", () => {
    const out = convertLines(
      [
        { description: "Design", quantity: 2, unitPrice: "500" },
        { description: "Hosting", quantity: 1, unitPrice: "250.00" },
      ],
      MXN,
      D,
    );
    expect(out.items.map((i) => i.unitPrice)).toEqual(["25.20", "12.60"]);
    expect(out.amountLocal).toBe("1250.00");
  });

  it("refuses a line that is not a price, or worth less than a cent", () => {
    expect(() =>
      convertLines(
        [{ description: "x", quantity: 1, unitPrice: "1,5" }],
        EUR,
        D,
      ),
    ).toThrow(LocalPriceError);
    expect(() =>
      convertLines(
        [{ description: "Gum", quantity: 1, unitPrice: "0.01" }],
        ARS,
        D,
      ),
    ).toThrow(/less than one US cent/);
  });
});

describe("Reflector quote", async () => {
  process.env.CLAUS_ROUTER_CONTRACT_ID =
    "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
  process.env.STELLAR_READ_ACCOUNT =
    "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
  const { quote } = await import("../src/server/modules/stellar/reflector");

  it("returns the feed's price with its precision and time", async () => {
    feed.next = { price: EUR, timestamp: BigInt(TS) };
    expect(await quote("EUR", (TS + 60) * 1000)).toMatchObject({
      currency: "EUR",
      price: EUR,
      decimals: 14,
      timestamp: TS,
      oracle: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
    });
  });

  it("refuses None, a stale price, and a currency the feed lacks", async () => {
    feed.next = null;
    await expect(quote("EUR", TS * 1000)).rejects.toThrow(
      /no current EUR price/,
    );
    feed.next = { price: EUR, timestamp: BigInt(TS) };
    await expect(quote("EUR", (TS + 4 * 86_400) * 1000)).rejects.toThrow(
      /too old/,
    );
    await expect(quote("IDR", TS * 1000)).rejects.toThrow(/no IDR price/);
  });
});
