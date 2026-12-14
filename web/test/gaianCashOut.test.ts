import { createHmac } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ReadPayment } from "../src/features/gaian/checkOrder";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// Paying a QR through Gaian, against a real Postgres. Only Gaian (fetch) and
// the Stellar network (rpc.ts) are stubbed; the order rules, the checks on
// the transaction, the quote's single use, the status rule and the webhook
// run for real. What it holds:
// - nothing is quoted for a country Gaian has not approved;
// - the order is built from the stored quote, once, and held to it;
// - a signed transaction that is not that payment is never sent;
// - verify's "pending" is retried with the same hash, and 200 + failed is a failure;
// - a finished order is never reopened, by the poll or by a replayed webhook;
// - a user event leaves no personal field anywhere;
// - the ledger is not touched.

const available = await postgresAvailable();

const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC = `USDC:${ISSUER}`;
const WALLET = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
const DEPOSIT = "GDQNY3PBOJOKYZSRMK2S7LHHGWZIUISD4QORETLMXEWXBI7KFZZMKTL3";
const QR =
  "00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B";

const net = vi.hoisted(() => ({
  submitted: [] as string[],
  hashes: 0,
  walletUnits: 50_000_000n,
  payments: new Map<string, unknown>(),
}));

vi.mock("../src/server/modules/stellar/rpc", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/server/modules/stellar/rpc")>();
  return {
    ...actual,
    config: () => ({
      network: "testnet",
      passphrase: "Test SDF Network ; September 2015",
      usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    }),
    walletHoldings: async () => ({
      exists: true,
      xlmUnits: 100_000_000n,
      subentries: 1,
      sponsoring: 0,
      sponsored: 0,
      xlmSellingLiabilities: 0n,
      assetUnits: net.walletUnits,
      trustline: true,
    }),
    readPayment: (xdr: string) => {
      const p = net.payments.get(xdr);
      if (!p) throw new Error(`unknown xdr ${xdr}`);
      return p;
    },
    submit: async (xdr: string) => {
      net.submitted.push(xdr);
      net.hashes += 1;
      return `hash-${net.hashes}`;
    },
  };
});

let calls: { method: string; path: string; body?: string }[] = [];
let market = "APPROVED";
let verifyAnswers: number[] = [];
let orderStatus = 2;
let orderPatch: Record<string, unknown> = {};
let orderSeq = 0;
let quoteSeq = 0;

function payment(units: bigint, over: Partial<ReadPayment> = {}): ReadPayment {
  return {
    source: WALLET,
    memo: { type: "text", value: `memo-${orderSeq}` },
    maxTime: Math.floor(Date.now() / 1000) + 300,
    foreignOpSource: false,
    ops: [{ type: "payment", destination: DEPOSIT, asset: USDC, units }],
    ...over,
  };
}

function gaianStub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      const method = init.method ?? "GET";
      calls.push({
        method,
        path: pathname,
        body: init.body as string | undefined,
      });
      const ok = (data: unknown) =>
        new Response(JSON.stringify({ success: true, requestId: "r", data }), {
          status: 200,
        });
      if (method === "POST" && pathname === "/api/v2/users")
        return ok({ userId: "gaian-user-1" });
      if (pathname.endsWith("/markets"))
        return ok({
          markets: { VN: { status: market }, BR: { status: "NOT_STARTED" } },
        });
      if (pathname === "/api/v2/parseQr")
        return ok({
          isValid: true,
          country: "VN",
          beneficiaryName: "TRAN MINH QUANG",
          bankName: "Techcombank",
          amount: null,
          currency: "VND",
        });
      if (pathname === "/api/v2/limits/user")
        return ok({
          velocity: { remaining: 3, retryAfterSeconds: 0 },
          countries: [
            {
              country: "VN",
              canTransact: true,
              maxNextTransactionUsd: 4000,
              dailyRemainingUsd: 50000,
            },
          ],
        });
      if (pathname === "/api/v2/quote")
        return ok({
          quoteId: `q-${++quoteSeq}`,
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
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
          qrInfo: {
            country: "VN",
            beneficiaryName: "TRAN MINH QUANG",
            bankName: "Techcombank",
          },
        });
      if (method === "POST" && pathname === "/api/v2/orders") {
        orderSeq += 1;
        const xdr = `UNSIGNED-${orderSeq}`;
        net.payments.set(xdr, payment(19_721_000n));
        return ok({
          orderId: `order-${orderSeq}`,
          status: 1,
          statusLabel: "awaiting_deposit",
          chainId: 148,
          depositAddress: DEPOSIT,
          encodedTransaction: xdr,
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          memo: `memo-${orderSeq}`,
          settlementAmount: "1.9721",
          settlementCurrency: "USDC",
          tokenAddress: USDC,
          settlementAmountBaseUnits: "19721000",
          ...orderPatch,
        });
      }
      if (pathname.endsWith("/verify")) {
        const status = verifyAnswers.shift() ?? 1;
        return ok({
          orderId: pathname.split("/")[4],
          status,
          statusLabel: ["pending", "verified", "failed"][status],
          transactionHash: JSON.parse(init.body as string).transactionHash,
          message: status === 2 ? "expired" : "ok",
          ...(status === 2 ? { reasonCode: "ORDER_EXPIRED" } : {}),
        });
      }
      if (method === "GET" && pathname.startsWith("/api/v2/orders/"))
        return ok({
          orderId: pathname.split("/")[4],
          status: orderStatus,
          statusLabel: "x",
        });
      return new Response(JSON.stringify({ message: "not stubbed" }), {
        status: 404,
      });
    }),
  );
}

describe.skipIf(!available)("Pay a QR through Gaian (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let schema: typeof import("../src/server/db/schema");
  let svc: typeof import("../src/server/modules/gaian/gaian.orders");
  let temp: IsolatedDb;
  const owner = "kasir";

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.GAIAN_API_KEY = "gaian_pub_test";
    process.env.GAIAN_API_SECRET = "gaian_secret_test";
    process.env.GAIAN_WEBHOOK_SECRET = "whsec_test";
    db = await import("../src/server/db/client");
    schema = await import("../src/server/db/schema");
    svc = await import("../src/server/modules/gaian/gaian.orders");
    await db.getDb().insert(schema.stellarAccounts).values({
      owner,
      address: WALLET,
      rulesHash: "h",
      activationTx: "t",
    });
  }, 60_000);

  beforeEach(() => {
    calls = [];
    market = "APPROVED";
    verifyAnswers = [];
    orderStatus = 2;
    orderPatch = {};
    net.submitted = [];
    net.walletUnits = 50_000_000n;
    gaianStub();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    for (const k of [
      "GAIAN_API_KEY",
      "GAIAN_API_SECRET",
      "GAIAN_WEBHOOK_SECRET",
    ])
      delete process.env[k];
    await db?.closeDb();
    await temp?.dispose();
  });

  const ledgerTxns = async () =>
    (await db.getDb().select().from(schema.ledgerTxns)).length;

  it("names the recipient first, and quotes nothing where Gaian has not approved you", async () => {
    const read = await svc.readQr(owner, QR);
    expect(read).toMatchObject({
      country: "VN",
      beneficiaryName: "TRAN MINH QUANG",
      ready: true,
    });

    market = "PENDING";
    await expect(
      svc.quoteQr(owner, { qr: QR, amount: "50000" }),
    ).rejects.toThrow(/still checking/);
    expect(calls.some((c) => c.path === "/api/v2/quote")).toBe(false);
  });

  it("pays the quoted amount once, retries a pending verify with the same hash, and follows it", async () => {
    const before = await ledgerTxns();
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    expect(quote.usdc).toBe("1.9721");
    const quoteBody = JSON.parse(
      calls.find((c) => c.path === "/api/v2/quote")?.body ?? "{}",
    );
    expect(quoteBody).toMatchObject({
      chainId: 148,
      settlementCurrency: "USDC",
      fromAddress: WALLET,
    });

    const prepared = await svc.prepareCashOut(owner, {
      quoteId: quote.quoteId,
      payWith: "USDC",
    });
    // A quote is single use, even by its owner.
    await expect(
      svc.prepareCashOut(owner, { quoteId: quote.quoteId, payWith: "USDC" }),
    ).rejects.toThrow(/already used/);

    net.payments.set("SIGNED-1", net.payments.get(prepared.xdr));
    verifyAnswers = [0, 0, 1];
    const done = await svc.completeCashOut(
      owner,
      { orderId: prepared.orderId, signedXdr: "SIGNED-1" },
      { gapMs: 1 },
    );
    expect(net.submitted).toEqual(["SIGNED-1"]);
    const verifies = calls.filter((c) => c.path.endsWith("/verify"));
    expect(verifies).toHaveLength(3);
    expect(
      new Set(verifies.map((v) => JSON.parse(v.body ?? "{}").transactionHash)),
    ).toEqual(new Set([done.hash]));
    expect(done.order).toMatchObject({
      status: 2,
      terminal: false,
      usdc: "1.9721",
    });
    // The wallet paid a third party: the books are not where this lives.
    expect(await ledgerTxns()).toBe(before);
  });

  it("never sends a signed transaction that is not the order", async () => {
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    const prepared = await svc.prepareCashOut(owner, {
      quoteId: quote.quoteId,
      payWith: "USDC",
    });
    net.payments.set(
      "SIGNED-ELSEWHERE",
      payment(19_721_000n, {
        memo: { type: "text", value: `memo-${orderSeq}` },
        ops: [
          {
            type: "payment",
            destination: ISSUER,
            asset: USDC,
            units: 19_721_000n,
          },
        ],
      }),
    );
    await expect(
      svc.completeCashOut(
        owner,
        { orderId: prepared.orderId, signedXdr: "SIGNED-ELSEWHERE" },
        { gapMs: 1 },
      ),
    ).rejects.toThrow();
    expect(net.submitted).toEqual([]);
  });

  it("refuses an order that asks for a different amount from the quote", async () => {
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    orderPatch = {
      settlementAmount: "2.5",
      settlementAmountBaseUnits: "25000000",
    };
    await expect(
      svc.prepareCashOut(owner, { quoteId: quote.quoteId, payWith: "USDC" }),
    ).rejects.toThrow(/different amount/);
  });

  it("says when the wallet is short, before placing anything", async () => {
    net.walletUnits = 1_000_000n;
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    const placed = calls.filter(
      (c) => c.method === "POST" && c.path === "/api/v2/orders",
    ).length;
    await expect(
      svc.prepareCashOut(owner, { quoteId: quote.quoteId, payWith: "USDC" }),
    ).rejects.toThrow(/Move the difference/);
    expect(
      calls.filter((c) => c.method === "POST" && c.path === "/api/v2/orders")
        .length,
    ).toBe(placed);
  });

  it("treats 200 with a failed verify as a failure, with Gaian's reason", async () => {
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    const prepared = await svc.prepareCashOut(owner, {
      quoteId: quote.quoteId,
      payWith: "USDC",
    });
    net.payments.set("SIGNED-F", net.payments.get(prepared.xdr));
    verifyAnswers = [2];
    const done = await svc.completeCashOut(
      owner,
      { orderId: prepared.orderId, signedXdr: "SIGNED-F" },
      { gapMs: 1 },
    );
    expect(done.order).toMatchObject({ status: 20, terminal: true, ok: false });
    expect(done.order.sentence).toMatch(/ORDER_EXPIRED/);
  });

  it("follows an order to the end by poll and webhook, and never reopens it", async () => {
    const quote = await svc.quoteQr(owner, { qr: QR, amount: "50000" });
    const prepared = await svc.prepareCashOut(owner, {
      quoteId: quote.quoteId,
      payWith: "USDC",
    });
    net.payments.set("SIGNED-W", net.payments.get(prepared.xdr));
    verifyAnswers = [1];
    orderStatus = 4;
    await svc.completeCashOut(
      owner,
      { orderId: prepared.orderId, signedXdr: "SIGNED-W" },
      { gapMs: 1 },
    );

    const { POST } = await import("../src/app/api/gaian/webhook/route");
    const deliver = (
      body: unknown,
      event = "order.status.updated",
      age = 0,
    ) => {
      const raw = JSON.stringify(body);
      const ts = Math.floor(Date.now() / 1000) - age;
      return POST(
        new Request("http://local/api/gaian/webhook", {
          method: "POST",
          body: raw,
          headers: {
            "x-gaian-event": event,
            "x-gaian-timestamp": String(ts),
            "x-gaian-signature": `sha256=${createHmac("sha256", "whsec_test").update(`${ts}.${raw}`).digest("hex")}`,
          },
        }),
      );
    };

    expect(
      (
        await deliver({
          orderId: prepared.orderId,
          status: 10,
          statusLabel: "completed",
        })
      ).status,
    ).toBe(200);
    // A late "processing", by webhook or poll, cannot reopen a completed order.
    await deliver({
      orderId: prepared.orderId,
      status: 4,
      statusLabel: "processing",
    });
    await svc.refreshOrder(prepared.orderId);
    const [row] = (await svc.listCashOuts(owner)).filter(
      (o) => o.id === prepared.orderId,
    );
    expect(row).toMatchObject({ status: 10, ok: true });

    expect(
      (
        await deliver(
          { orderId: prepared.orderId, status: 20 },
          "order.status.updated",
          600,
        )
      ).status,
    ).toBe(401);
  });

  it("keeps nothing personal from a user event", async () => {
    const { POST } = await import("../src/app/api/gaian/webhook/route");
    const raw = JSON.stringify({
      userId: "gaian-user-1",
      kycStatus: "APPROVED",
      firstName: "Nguyen",
      lastName: "Van A",
      nationalId: "X0000000",
      dateOfBirth: "1990-01-01",
    });
    const ts = Math.floor(Date.now() / 1000);
    const res = await POST(
      new Request("http://local/api/gaian/webhook", {
        method: "POST",
        body: raw,
        headers: {
          "x-gaian-event": "user.status.updated",
          "x-gaian-timestamp": String(ts),
          "x-gaian-signature": `sha256=${createHmac("sha256", "whsec_test").update(`${ts}.${raw}`).digest("hex")}`,
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.path.endsWith("/markets"))).toBe(true);
    const everything = JSON.stringify([
      await db.getDb().select().from(schema.gaianUsers),
      await db.getDb().select().from(schema.auditLog),
      await db.getDb().select().from(schema.gaianOrders),
    ]);
    for (const secret of ["Nguyen", "Van A", "X0000000", "1990-01-01"])
      expect(everything).not.toContain(secret);
  });
});
