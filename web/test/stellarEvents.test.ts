import { describe, expect, it } from "vitest";
import {
  type ChainEvent,
  ChainShapeError,
  readPaid,
  readRefunded,
  readRulesSet,
  readWithdrawn,
} from "../src/features/stellar/events";
import { whyNotOurs } from "../src/features/stellar/verify";
import {
  MERCHANT,
  PAYER,
  ROUTER,
  realPaidEvent,
} from "./fixtures/stellarPaidEvent";

describe("claus_router events", () => {
  it("read the real paid event from testnet", () => {
    expect(readPaid(realPaidEvent)).toEqual({
      kind: "paid",
      paymentId: "smoke_1",
      merchant: MERCHANT,
      payer: PAYER,
      units: 250_000_000n,
      allocations: [
        { target: "tax_reserve", units: 50_000_000n },
        { target: "pos:emergency", units: 25_000_000n },
        { target: "merchant_payable", units: 175_000_000n },
      ],
    });
  });

  const tweak = (
    data: Record<string, unknown>,
    topics?: unknown[],
  ): ChainEvent => ({
    ...realPaidEvent,
    topics: topics ?? realPaidEvent.topics,
    data: { ...(realPaidEvent.data as object), ...data },
  });

  it("refuse anything in a shape claus_router does not write", () => {
    expect(() => readPaid(tweak({}, ["withdrawn", MERCHANT]))).toThrow(
      ChainShapeError,
    );
    expect(() => readPaid(tweak({}, ["paid", "x", "not-an-address"]))).toThrow(
      ChainShapeError,
    );
    expect(() => readPaid(tweak({ amount: "250000000" }))).toThrow(/amount/);
    expect(() => readPaid(tweak({ payer: "nobody" }))).toThrow(/payer/);
    expect(() =>
      readPaid(tweak({ allocations: [{ amount: 1n, target: ["Vault"] }] })),
    ).toThrow();
  });

  it("refuse shares that do not add up to the amount", () => {
    expect(() => readPaid(tweak({ amount: 250_000_001n }))).toThrow(/add up/);
  });

  it("read withdrawn, refunded and rules_set", () => {
    expect(
      readWithdrawn({
        ...realPaidEvent,
        topics: ["withdrawn", MERCHANT],
        data: { amount: 175_000_000n, target: ["Payable"], to: MERCHANT },
      }),
    ).toEqual({
      kind: "withdrawn",
      merchant: MERCHANT,
      target: "merchant_payable",
      to: MERCHANT,
      units: 175_000_000n,
    });
    expect(
      readRefunded({
        ...realPaidEvent,
        topics: ["refunded", "p1", MERCHANT],
        data: {
          amount: 1_000_000_000n,
          to: PAYER,
          allocations: [
            { amount: 200_000_000n, target: ["Tax"] },
            { amount: 800_000_000n, target: ["Payable"] },
          ],
        },
      }).allocations,
    ).toHaveLength(2);
    expect(
      readRulesSet({
        ...realPaidEvent,
        topics: ["rules_set", MERCHANT],
        data: { count: 2 },
      }),
    ).toEqual({ kind: "rules_set", merchant: MERCHANT, count: 2 });
  });
});

describe("whyNotOurs", () => {
  const paid = readPaid(realPaidEvent);
  const expected = {
    paymentId: "smoke_1",
    provider: "stellar",
    amountMinor: 2500n,
    merchantAddress: MERCHANT,
  };

  it("accepts exactly the payment that was asked for", () => {
    expect(whyNotOurs(paid, expected, ROUTER, ROUTER)).toBeNull();
  });

  it("names the first thing that is wrong", () => {
    expect(whyNotOurs(paid, expected, ROUTER, "CAAAA")).toMatch(
      /Claus contract/,
    );
    expect(
      whyNotOurs(paid, { ...expected, provider: "escrow" }, ROUTER, ROUTER),
    ).toMatch(/Stellar rail/);
    expect(
      whyNotOurs(paid, { ...expected, paymentId: "other" }, ROUTER, ROUTER),
    ).toMatch(/different payment/);
    expect(
      whyNotOurs(paid, { ...expected, merchantAddress: null }, ROUTER, ROUTER),
    ).toMatch(/not turned/);
    expect(
      whyNotOurs(paid, { ...expected, merchantAddress: PAYER }, ROUTER, ROUTER),
    ).toMatch(/different merchant/);
    expect(
      whyNotOurs(paid, { ...expected, amountMinor: 2501n }, ROUTER, ROUTER),
    ).toMatch(/different amount/);
  });
});
