import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Checkout,
  Claus,
  ClausError,
  constructEvent,
  type WebhookEvent,
} from "../../packages/js/src/index";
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
const _sameShape = (v: CheckoutView): Checkout => v;
void _sameShape;

const BASE = "http://claus.test";

describe.skipIf(!available)("@claus/js end to end (Postgres)", () => {
  let temp: IsolatedDb;
  let db: typeof import("../src/server/db/client");
  let claus: Claus;
  let hookSecret: string;
  let hook: Server;
  const received: { body: string; signature: string | undefined }[] = [];
  const owner = "sdkshop";

  /** `fetch` for the SDK that answers from the route handlers. */
  async function routes(input: RequestInfo | URL, init?: RequestInit) {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    const create = await import("../src/app/api/v1/checkouts/route");
    const one = await import("../src/app/api/v1/checkouts/[id]/route");
    if (path === "/api/v1/checkouts" && request.method === "POST")
      return create.POST(request);
    const id = /^\/api\/v1\/checkouts\/([^/]+)$/.exec(path)?.[1];
    if (id && request.method === "GET")
      return one.GET(request, {
        params: Promise.resolve({ id: decodeURIComponent(id) }),
      });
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

    const { key } = await developer.createApiKey(owner, "sdk test");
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
});
