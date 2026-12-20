import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  context: undefined as any,
  responses: new Map<string, { fingerprint: string; result: unknown }>(),
  mismatch: class extends Error {},
  createCheckout: vi.fn(),
  checkoutFor: vi.fn(),
  idempotencyKey: vi.fn(() => "key-token"),
  idempotent: vi.fn(async (caller, key, method, path, payload, work) => {
    const fingerprint = JSON.stringify(payload);
    const recordKey = `${caller?.keyId ?? "authenticated-key-id"}:${key}:${method}:${path}`;
    state.context = {
      caller: caller ?? {
        owner: "authenticated-owner",
        keyId: "authenticated-key-id",
      },
      key,
      method,
      path,
      payload,
    };
    const existing = state.responses.get(recordKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new state.mismatch();
      return existing.result;
    }
    const result = await work({ transaction: true });
    state.responses.set(recordKey, { fingerprint, result });
    return result;
  }),
  createInvoice: vi.fn(),
  createLink: vi.fn(),
}));

vi.mock("../src/server/modules/developer/api", () => ({
  api: async (
    _request: Request,
    work: (ctx: any) => Promise<unknown>,
    status = 200,
  ) => {
    const body = await _request.json().catch(() => undefined);
    const response = await work({
      owner: "authenticated-owner",
      keyId: "authenticated-key-id",
      origin: "https://merchant.test",
      body,
      url: new URL(_request.url),
      note: vi.fn(),
      idempotent: (payload: unknown, operation: (tx: unknown) => Promise<unknown>) => {
        state.context = { ...state.context, status };
        return state.idempotent(
          { owner: "authenticated-owner", keyId: "authenticated-key-id" },
          "key-token",
          "POST",
          _request.url ? new URL(_request.url).pathname : "",
          payload,
          async (tx: unknown) => ({ status, body: await operation(tx) }),
        ).then((result: any) => {
          state.context.status = status;
          return result.body;
        });
      },
    });
    return Response.json(response, { status });
  },
  createLinkInput: { parse: (value: unknown) => value },
  linkApi: (link: unknown) => link,
  invoiceApi: vi.fn((invoice) => ({ id: invoice.id, object: "invoice" })),
  invoiceCreate: {
    parse: vi.fn((value: any) => ({ ...value, number: value.number ?? `INV-${Math.random()}` })),
  },
  limitOf: () => 20,
  list: vi.fn(),
}));
vi.mock("../src/server/modules/invoices/invoices.service", () => ({
  createInvoice: vi.fn((owner, input, tx) => {
    state.createInvoice(owner, input, tx);
    return { id: "inv-1" };
  }),
  listInvoices: vi.fn(),
}));
vi.mock("../src/features/invoices/input", () => ({
  invoiceInput: { parse: (value: unknown) => value },
}));
vi.mock("../src/server/modules/developer/paymentLinks", () => ({
  createLink: state.createLink,
  linkApi: (link: unknown) => link,
}));
vi.mock("../src/server/modules/paymentLinks/paymentLinks.schema", () => ({
  createLinkInput: { parse: (value: unknown) => value },
}));
vi.mock("../src/server/modules/paymentLinks/paymentLinks.service", () => ({
  createLink: state.createLink,
}));
vi.mock("../src/server/modules/developer/checkouts", () => ({
  checkoutFor: state.checkoutFor,
  createCheckout: state.createCheckout,
}));
vi.mock("../src/server/modules/developer/http", () => ({
  apiError: (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status }),
  apiJson: (body: unknown, status: number) => Response.json(body, { status }),
  authorize: vi.fn(async () => ({
    owner: "authenticated-owner",
    keyId: "authenticated-key-id",
    scopes: ["write"],
    scope: "write",
  })),
  BodyTooLargeError: class extends Error {},
  publicOrigin: () => "https://merchant.test",
  readBody: async (request: Request) => request.json(),
  recordCall: vi.fn(),
  requestIdOf: () => "req-test",
  withRequestId: async (response: Response) => response,
}));
vi.mock("../src/server/modules/developer/idempotency", () => ({
  idempotent: state.idempotent,
  IdempotencyMismatch: state.mismatch,
  idempotencyKey: state.idempotencyKey,
}));
vi.mock("../src/server/db/client", () => ({ getDb: vi.fn() }));
vi.mock("../src/server/modules/invoices/invoices.service", () => ({
  createInvoice: vi.fn(async (_owner, input, tx) => ({
    id: "inv-1",
    input,
    tx,
  })),
  listInvoices: vi.fn(),
}));
vi.mock("../src/server/modules/paymentLinks/paymentLinks.service", () => ({
  createLink: vi.fn(async (_owner, input, tx) => ({ id: "link-1", input, tx })),
}));

import { POST as createCheckoutRoute } from "../src/app/api/v1/checkouts/route";
import { POST as createInvoiceRoute } from "../src/app/api/v1/invoices/route";
import { POST as createPaymentLinkRoute } from "../src/app/api/v1/payment_links/route";
import { createInvoice } from "../src/server/modules/invoices/invoices.service";
import { createLink } from "../src/server/modules/paymentLinks/paymentLinks.service";

const request = (path: string, body: object) =>
  new Request(`https://merchant.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.context = undefined;
  state.responses.clear();
  state.createCheckout.mockResolvedValue({ id: "checkout-1" });
  state.checkoutFor.mockResolvedValue({
    id: "checkout-1",
    object: "checkout",
    status: "open",
    rails: ["stellar"],
    stellar: { network: "testnet", contract_id: "asset" },
    payments: [],
  });
});

describe("idempotent creation routes", () => {
  it("wires invoice and payment-link creation through the authenticated transaction", async () => {
    const invoiceBody = { number: "INV-1" };
    const linkBody = { slug: "pay", title: "Pay" };
    await createInvoiceRoute(request("/api/v1/invoices", invoiceBody));
    expect(state.context.payload).toEqual(invoiceBody);
    expect(createInvoice).toHaveBeenCalledWith(
      "authenticated-owner",
      invoiceBody,
      { transaction: true },
    );

    await createPaymentLinkRoute(request("/api/v1/payment_links", linkBody));
    expect(state.context.payload).toEqual({
      description: null,
      amount: null,
      slug: "pay",
      title: "Pay",
    });
    expect(createLink).toHaveBeenCalledWith(
      "authenticated-owner",
      { ...linkBody, description: null, amount: null },
      { transaction: true },
    );
  });

  it("replays an invoice request without an explicit number", async () => {
    const body = {
      client_name: "A",
      due_date: "2026-12-31",
      items: [{ description: "Service", quantity: 1, unit_price: "1.00" }],
    };
    const first = await createInvoiceRoute(request("/api/v1/invoices", body));
    const replay = await createInvoiceRoute(request("/api/v1/invoices", body));
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(await first.json());
    expect(createInvoice).toHaveBeenCalledTimes(1);
  });

  it("replays the full checkout response and rejects a mismatched payload for the key owner", async () => {
    const body = { amount: "1.00", currency: "USD", description: "Order" };
    const first = await createCheckoutRoute(request("/api/v1/checkouts", body));
    const firstBody = await first.json();
    const replay = await createCheckoutRoute(
      request("/api/v1/checkouts", body),
    );
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(firstBody);
    expect(first.status).toBe(201);
    expect(firstBody).toMatchObject({
      object: "checkout",
      status: "open",
      rails: ["stellar"],
      stellar: { network: "testnet", contract_id: "asset" },
      payments: [],
    });
    expect(state.context).toMatchObject({
      caller: { owner: "authenticated-owner", keyId: "authenticated-key-id" },
      key: "key-token",
      method: "POST",
      path: "/api/v1/checkouts",
      payload: body,
    });
    expect(state.createCheckout).toHaveBeenCalledTimes(1);
    expect(state.checkoutFor).toHaveBeenCalledTimes(1);
    const mismatch = await createCheckoutRoute(
      request("/api/v1/checkouts", { ...body, amount: "2.00" }),
    );
    expect(mismatch.status).toBe(422);
    expect(await mismatch.json()).toMatchObject({
      error: { code: "idempotency_key_reused" },
    });
    expect(state.createCheckout).toHaveBeenCalledTimes(1);
  });

  it("preserves the stable creation status for invoice and payment-link calls", async () => {
    const invoiceBody = { number: "INV-1" };
    const linkBody = { slug: "pay", title: "Pay" };
    expect(
      (await createInvoiceRoute(request("/api/v1/invoices", invoiceBody)))
        .status,
    ).toBe(201);
    expect(
      (await createPaymentLinkRoute(request("/api/v1/payment_links", linkBody)))
        .status,
    ).toBe(201);
    expect(state.context.status).toBe(201);
  });
});
