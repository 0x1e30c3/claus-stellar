import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decimalUnits,
  readOrder,
  readQuote,
  unitsText,
} from "../src/features/gaian/order";
import { shortfallCents } from "../src/features/gaian/sandbox";
import {
  readOrderEvent,
  readUserEvent,
  verifyGaianWebhook,
} from "../src/features/gaian/webhook";

// The pure half of paying a QR through Gaian: what a quote and an order must
// say before anyone is asked to sign, and which deliveries are believed.

const USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const DEPOSIT = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";

const quote = {
  quoteId: "q1",
  fiatAmount: 50000,
  fiatCurrency: "VND",
  settlementAmount: "1.9721",
  settlementCurrency: "USDC",
  chainId: 148,
  exchangeRate: "25805.0",
  protocolFeeUsd: "0.01",
  minimumFeeUsd: "0",
  tenantFeeUsd: "0",
  settlementBaseUsd: "1.9621",
  expiresAt: "2026-12-14T10:02:00Z",
  qrInfo: {
    country: "VN",
    beneficiaryName: "TRAN MINH QUANG",
    bankName: "Techcombank",
  },
};

const order = {
  orderId: "o1",
  status: 1,
  statusLabel: "awaiting_deposit",
  chainId: 148,
  depositAddress: DEPOSIT,
  encodedTransaction: "AAAA",
  expiresAt: "2026-12-14T10:10:00Z",
  memo: "GAIAN-o1",
  settlementAmount: "1.9721",
  settlementCurrency: "USDC",
  tokenAddress: USDC,
  settlementAmountBaseUnits: "19721000",
};

const want = { usdc: USDC, quotedUnits: 19_721_000n, payWith: "USDC" as const };

describe("readQuote", () => {
  it("reads a Stellar USDC quote into base units", () => {
    const q = readQuote(quote);
    expect(q.ok && q.units).toBe(19_721_000n);
    expect(q.ok && q.beneficiaryName).toBe("TRAN MINH QUANG");
  });

  it("refuses a quote on another chain, or one it cannot read", () => {
    expect(readQuote({ ...quote, chainId: 1 }).ok).toBe(false);
    expect(readQuote({ ...quote, settlementAmount: "abc" }).ok).toBe(false);
    expect(readQuote({ ...quote, expiresAt: "soon" }).ok).toBe(false);
    expect(readQuote(null).ok).toBe(false);
  });
});

describe("readOrder", () => {
  it("accepts the order that matches its quote", () => {
    const o = readOrder(order, want);
    expect(o.ok && o.units).toBe(19_721_000n);
  });

  it.each([
    ["another USDC", { tokenAddress: "USDC:GOTHER" }, /different USDC/],
    [
      "a different amount",
      { settlementAmount: "2.0", settlementAmountBaseUnits: "20000000" },
      /different amount/,
    ],
    [
      "amounts that disagree",
      { settlementAmountBaseUnits: "19721001" },
      /do not agree/,
    ],
    ["no memo", { memo: "" }, /no memo/],
    ["no deposit address", { depositAddress: "nope" }, /deposit address/],
  ])("refuses %s", (_name, change, reason) => {
    const o = readOrder({ ...order, ...change }, want);
    expect(o.ok).toBe(false);
    expect(!o.ok && o.reason).toMatch(reason);
  });

  it("refuses a deposit address other than the configured one", () => {
    const o = readOrder(order, {
      ...want,
      depositAddress: `GA${"A".repeat(55)}`,
    });
    expect(!o.ok && o.reason).toMatch(/does not know as Gaian/);
  });

  it("needs a ceiling to pay with XLM", () => {
    expect(readOrder(order, { ...want, payWith: "XLM" }).ok).toBe(false);
    const o = readOrder(
      { ...order, sendMax: "12.5" },
      { ...want, payWith: "XLM" },
    );
    expect(o.ok && o.sendMaxUnits).toBe(125_000_000n);
  });
});

describe("units", () => {
  it("reads and writes seven places", () => {
    expect(decimalUnits("1.9721")).toBe(19_721_000n);
    expect(decimalUnits("1.12345678")).toBeNull();
    expect(unitsText(19_721_000n)).toBe("1.9721");
    expect(unitsText(20_000_000n)).toBe("2");
  });

  it("rounds a wallet's shortfall up to whole cents", () => {
    expect(shortfallCents(0n, 19_721_000n)).toBe("1.98");
    expect(shortfallCents(19_721_000n, 19_721_000n)).toBeNull();
    expect(shortfallCents(10_000_000n, 10_000_001n)).toBe("0.01");
  });
});

describe("verifyGaianWebhook", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({
    orderId: "o1",
    status: 10,
    statusLabel: "completed",
  });
  const now = 1_800_000_000;
  const sign = (ts: number, raw: string) =>
    `sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`;

  it("believes a signed, recent delivery", () => {
    expect(
      verifyGaianWebhook({
        secret,
        timestamp: String(now),
        signature: sign(now, body),
        rawBody: body,
        nowSeconds: now,
      }),
    ).toEqual({ ok: true });
  });

  it("refuses a bad signature, a stale stamp, and a re-serialised body", () => {
    expect(
      verifyGaianWebhook({
        secret,
        timestamp: String(now),
        signature: sign(now, body).replace(/.$/, "0"),
        rawBody: body,
        nowSeconds: now,
      }).ok,
    ).toBe(false);
    const old = now - 301;
    expect(
      verifyGaianWebhook({
        secret,
        timestamp: String(old),
        signature: sign(old, body),
        rawBody: body,
        nowSeconds: now,
      }),
    ).toEqual({ ok: false, reason: "stale timestamp" });
    // Same JSON, different bytes: the raw body is what was signed.
    const reformatted = JSON.stringify(JSON.parse(body), null, 1);
    expect(
      verifyGaianWebhook({
        secret,
        timestamp: String(now),
        signature: sign(now, body),
        rawBody: reformatted,
        nowSeconds: now,
      }).ok,
    ).toBe(false);
    expect(
      verifyGaianWebhook({
        secret,
        timestamp: null,
        signature: null,
        rawBody: body,
        nowSeconds: now,
      }).ok,
    ).toBe(false);
  });

  it("takes only the status from an order event, and only the id from a user event", () => {
    expect(readOrderEvent(JSON.parse(body))).toEqual({
      orderId: "o1",
      status: 10,
      statusLabel: "completed",
    });
    expect(readOrderEvent({ orderId: "o1", status: "10" })).toBeNull();
    const user = {
      userId: "u1",
      kycStatus: "APPROVED",
      firstName: "Nguyen",
      nationalId: "X0000000",
      dateOfBirth: "1990-01-01",
    };
    expect(readUserEvent(user)).toEqual({ userId: "u1" });
  });
});
