import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Balances,
  type Checkout,
  Claus,
  ClausError,
  constructEvent,
  type Invoice,
  type PaymentLink,
  type WebhookEvent,
} from "../../packages/js/src/index";
import type {
  BalancesApi,
  InvoiceApi,
  PaymentLinkApi,
} from "../src/server/modules/developer/api";
import type { CheckoutView } from "../src/server/modules/developer/developer.schema";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// @claus/js against the real API: the SDK's own `fetch` is pointed at the
// route handlers themselves, so a checkout is created by the real POST,
// read back by the real GET, paid through the same `applyInvoicePayment`
// the Stellar rail ends in, and the webhook it fires is delivered over HTTP
// to a local endpoint and verified with the SDK. Nothing between the SDK and
// the database is stubbed. Skipped without a local Postgres.
const available = await postgresAvailable();

// What the server returns must be what the SDK promises. A field renamed on
// one side and not the other fails the typecheck, not a customer.
const _sameShape = [
  (v: CheckoutView): Checkout => v,
  (v: InvoiceApi): Invoice => v,
  (v: PaymentLinkApi): PaymentLink => v,
  (v: BalancesApi): Balances => v,
];
void _sameShape;

const BASE = "https://claus.test";

describe.skipIf(!available)("@claus/js end to end (Postgres)", () => {
  let temp: IsolatedDb;
  let db: typeof import("../src/server/db/client");
  let claus: Claus;
  let hookSecret: string;
  let hook: Server;
  let apiKey = "";
  const received: { body: string; signature: string | undefined }[] = [];
  const owner = "sdkshop";

  /**
   * `fetch` for the SDK that answers from the route handlers, matched the
   * way Next matches them: the folder path, with `[id]` as a parameter.
   */
  const ROUTES: [RegExp, () => Promise<Record<string, unknown>>][] = [
    [
      /^\/api\/v1\/checkouts$/,
      () => import("../src/app/api/v1/checkouts/route"),
    ],
    [
      /^\/api\/v1\/checkouts\/([^/]+)$/,
      () => import("../src/app/api/v1/checkouts/[id]/route"),
    ],
    [
      /^\/api\/v1\/checkouts\/([^/]+)\/void$/,
      () => import("../src/app/api/v1/checkouts/[id]/void/route"),
    ],
    [/^\/api\/v1\/invoices$/, () => import("../src/app/api/v1/invoices/route")],
    [
      /^\/api\/v1\/invoices\/([^/]+)$/,
      () => import("../src/app/api/v1/invoices/[id]/route"),
    ],
    [
      /^\/api\/v1\/invoices\/([^/]+)\/void$/,
      () => import("../src/app/api/v1/invoices/[id]/void/route"),
    ],
    [
      /^\/api\/v1\/payment_links$/,
      () => import("../src/app/api/v1/payment_links/route"),
    ],
    [
      /^\/api\/v1\/payment_links\/([^/]+)$/,
      () => import("../src/app/api/v1/payment_links/[id]/route"),
    ],
    [/^\/api\/v1\/balances$/, () => import("../src/app/api/v1/balances/route")],
    [
      /^\/api\/v1\/reports\/settlement$/,
      () => import("../src/app/api/v1/reports/settlement/route"),
    ],
    [
      /^\/api\/v1\/stellar\/transactions$/,
      () => import("../src/app/api/v1/stellar/transactions/route"),
    ],
    [
      /^\/api\/v1\/stellar\/transactions\/submit$/,
      () => import("../src/app/api/v1/stellar/transactions/submit/route"),
    ],
  ];

  async function routes(input: RequestInfo | URL, init?: RequestInit) {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    for (const [pattern, load] of ROUTES) {
      const match = pattern.exec(path);
      if (!match) continue;
      const handler = (await load())[request.method] as
        | ((r: Request, c: unknown) => Promise<Response>)
        | undefined;
      if (!handler) return new Response("method not allowed", { status: 405 });
      return handler(request, {
        params: Promise.resolve({ id: decodeURIComponent(match[1] ?? "") }),
      });
    }
    return new Response("not found", { status: 404 });
  }

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.APP_URL = BASE;
    db = await import("../src/server/db/client");
    const developer = await import(
      "../src/server/modules/developer/developer.service"
    );

    hook = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        received.push({
          body,
          signature: req.headers["claus-signature"] as string | undefined,
        });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => hook.listen(0, "127.0.0.1", resolve));
    const port = (hook.address() as AddressInfo).port;

    const { key } = await developer.createApiKey(owner, "sdk test", {
      scopes: ["read", "write", "move"],
    });
    apiKey = key;
    ({ secret: hookSecret } = await developer.setWebhook(
      owner,
      `http://127.0.0.1:${port}/claus`,
    ));
    claus = new Claus({ apiKey: key, baseUrl: BASE, fetch: routes });
  }, 60_000);

  afterAll(async () => {
    delete process.env.APP_URL;
    await new Promise((resolve) => hook?.close(resolve));
    await db?.closeDb();
    await temp?.dispose();
  });

  let created: Checkout;

  it("creates a checkout through the real API", async () => {
    created = await claus.createCheckout({
      amount: "25.00",
      reference: "order_1042",
      description: "Coffee x2",
    });
    expect(created).toMatchObject({
      object: "checkout",
      status: "open",
      currency: "USD",
      amount: "25.00",
      amount_minor: "2500",
      paid_minor: "0",
      reference: "order_1042",
      rails: expect.any(Array),
      payments: [],
    });
    expect(created.url.startsWith(`${BASE}/`)).toBe(true);
  });

  it("reads it back, and refuses someone else's key", async () => {
    expect(await claus.getCheckout(created.id)).toMatchObject({
      id: created.id,
      status: "open",
    });
    const stranger = new Claus({
      apiKey: "claus_sk_nope_nope",
      baseUrl: BASE,
      fetch: routes,
    });
    await expect(stranger.getCheckout(created.id)).rejects.toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  it("turns the API's refusals into errors you can read", async () => {
    const refusal = await claus
      .createCheckout({ amount: "-3" })
      .catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(ClausError);
    expect(refusal).toMatchObject({ status: 400 });
    await expect(claus.getCheckout("NOSUCHCHECKOUT1")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  it("is paid, says so when read back, and sends a webhook the SDK verifies", async () => {
    const { applyInvoicePayment } = await import(
      "../src/server/modules/payments/applyPayment"
    );
    await applyInvoicePayment(owner, created.id, "2500", { await: true });

    const paid = await claus.getCheckout(created.id);
    expect(paid).toMatchObject({ status: "paid", paid_minor: "2500" });

    expect(received).toHaveLength(1);
    const [delivery] = received;
    const event: WebhookEvent = await constructEvent(
      hookSecret,
      delivery.body,
      delivery.signature,
    );
    expect(event.type).toBe("checkout.paid");
    expect(event.data).toMatchObject({
      id: created.id,
      status: "paid",
      reference: "order_1042",
    });

    // The same bytes under another secret, or edited, are refused.
    await expect(
      constructEvent("whsec_other", delivery.body, delivery.signature),
    ).rejects.toThrow();
    await expect(
      constructEvent(
        hookSecret,
        delivery.body.replace("2500", "1"),
        delivery.signature,
      ),
    ).rejects.toThrow();
  });

  it("lists checkouts by status and reference, and voids an unpaid one", async () => {
    const second = await claus.createCheckout({
      amount: "9.50",
      reference: "order_1043",
    });
    const open = await claus.listCheckouts({ status: "open" });
    expect(open.data.map((c) => c.id)).toEqual([second.id]);
    const byRef = await claus.listCheckouts({ reference: "order_1042" });
    expect(byRef.data).toHaveLength(1);
    expect(byRef.data[0].status).toBe("paid");
    const one = await claus.listCheckouts({ limit: 1 });
    expect(one).toMatchObject({ object: "list", has_more: true });

    expect(await claus.voidCheckout(second.id)).toMatchObject({
      status: "void",
    });
    // Paid is paid: it cannot be voided afterwards.
    await expect(claus.voidCheckout(created.id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it("creates, lists, reads and voids invoices, kept apart from checkouts", async () => {
    const invoice = await claus.createInvoice({
      number: "INV-API-1",
      client_name: "Acme",
      due_date: "2027-01-31",
      items: [
        { description: "Design", quantity: 2, unit_price: "60.00" },
        { description: "Revisions", quantity: 1, unit_price: "15.50" },
      ],
    });
    expect(invoice).toMatchObject({
      object: "invoice",
      status: "open",
      amount: "135.50",
      amount_minor: "13550",
    });
    expect(invoice.url.startsWith(`${BASE}/i/`)).toBe(true);
    await expect(
      claus.createInvoice({
        number: "INV-API-1",
        client_name: "Acme",
        due_date: "2027-01-31",
        items: [{ description: "Again", quantity: 1, unit_price: "1.00" }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      claus.createInvoice({
        client_name: "",
        due_date: "soon",
        items: [],
      }),
    ).rejects.toMatchObject({ status: 400, code: "invalid_request" });

    const listed = await claus.listInvoices();
    expect(listed.data.map((i) => i.id)).toEqual([invoice.id]);
    expect(await claus.getInvoice(invoice.id)).toMatchObject({
      number: "INV-API-1",
    });
    // A checkout is not an invoice, and the other way round.
    await expect(claus.getInvoice(created.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await claus.voidInvoice(invoice.id)).toMatchObject({
      status: "void",
    });
  });

  it("creates payment links, changes them and switches them off", async () => {
    const fixed = await claus.createPaymentLink({
      slug: "logo-design",
      title: "Logo design",
      amount: "40.00",
    });
    expect(fixed).toMatchObject({
      object: "payment_link",
      amount: "40.00",
      active: true,
      url: `${BASE}/pay/${owner}/logo-design`,
    });
    const open = await claus.createPaymentLink({ slug: "tips", title: "Tips" });
    expect(open.amount).toBeNull();
    await expect(
      claus.createPaymentLink({ slug: "tips", title: "Again" }),
    ).rejects.toMatchObject({ status: 409 });

    const changed = await claus.updatePaymentLink(fixed.id, {
      amount: "45.00",
      active: false,
    });
    expect(changed).toMatchObject({ amount: "45.00", active: false });
    expect(
      (await claus.listPaymentLinks({ active: true })).data.map((l) => l.slug),
    ).toEqual(["tips"]);
    expect(await claus.getPaymentLink(open.id)).toMatchObject({ slug: "tips" });
  });

  it("reads balances and the settlement report from the books", async () => {
    const balances = await claus.getBalances();
    expect(balances).toMatchObject({ object: "balances", stellar: null });
    const today = new Date().toISOString().slice(0, 10);
    const report = await claus.getSettlementReport({ from: today, to: today });
    expect(report).toMatchObject({
      object: "settlement_report",
      reconciliation: { balanced: true },
    });
    await expect(
      claus.getSettlementReport({ from: today, to: "2000-01-01" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("builds nothing to sign until the rail is on, and refuses a bad request first", async () => {
    await expect(
      claus.prepareTransaction({
        action: "withdraw",
        target: "merchant_payable",
        amount: "5.00",
      }),
    ).rejects.toMatchObject({ status: 409, code: "rail_off" });
    await expect(
      claus.prepareTransaction({
        action: "deposit",
        target: "platform_fee",
        amount: "5.00",
        from: "nobody",
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("is what the Agent Skill's script drives too, over real HTTP", async () => {
    // The skill's CLI runs as its own process, as an agent would run it,
    // against an HTTP server that answers from the same route handlers.
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const response = await routes(`${BASE}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: body || undefined,
      });
      res.writeHead(response.status, { "content-type": "application/json" });
      res.end(await response.text());
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const port = (server.address() as AddressInfo).port;
    const script = join(
      __dirname,
      "..",
      "..",
      "skills",
      "claus",
      "scripts",
      "claus.mjs",
    );
    const run = async (...args: string[]) => {
      try {
        const { stdout } = await promisify(execFile)(
          process.execPath,
          [script, ...args],
          {
            env: {
              ...process.env,
              CLAUS_BASE_URL: `http://127.0.0.1:${port}`,
              CLAUS_API_KEY: apiKey,
            },
          },
        );
        return { code: 0, out: JSON.parse(stdout) };
      } catch (e) {
        const err = e as { code: number; stdout: string; stderr: string };
        return {
          code: err.code,
          out: err.stdout ? JSON.parse(err.stdout) : err.stderr,
        };
      }
    };
    try {
      const made = await run(
        "checkout",
        "--amount",
        "12.00",
        "--reference",
        "agent_1",
      );
      expect(made).toMatchObject({
        code: 0,
        out: { status: "open", amount: "12.00" },
      });
      const found = await run("checkouts", "--reference", "agent_1");
      expect(found.out.data[0].id).toBe(made.out.id);

      const invoice = await run(
        "invoice",
        "--client",
        "Acme: Ltd",
        "--due",
        "2027-02-01",
        "--item",
        "Design: logo:2:60.00",
        "--item",
        "Revisions:1:15.50",
      );
      expect(invoice.out).toMatchObject({ amount: "135.50" });
      expect(invoice.out.items[0].description).toBe("Design: logo");

      expect((await run("balances")).out).toMatchObject({ object: "balances" });
      // A refusal exits non-zero with the API's own sentence.
      const refused = await run("checkout-void", "--id", created.id);
      expect(refused.code).toBe(1);
      expect(refused.out.error.code).toBe("conflict");
      // A missing flag is a usage error, not a request.
      expect((await run("checkout")).code).toBe(2);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
