import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as any[],
}));

vi.mock("../src/server/modules/developer/api", () => ({
  api: async (_request: Request, work: (ctx: any) => Promise<unknown>, status = 200) => {
    const result = await work({
      owner: "owner-1",
      origin: "https://merchant.test",
      url: new URL(_request.url),
      body: await _request.json().catch(() => undefined),
      note: vi.fn(),
      idempotent: async (payload: unknown, operation: (tx: unknown) => Promise<unknown>) => {
        state.calls.push({ path: new URL(_request.url).pathname, payload });
        return operation({ tx: true });
      },
    });
    return Response.json(result, { status });
  },
  idOf: (id: string) => id,
  linkApi: (x: unknown) => x,
  invoiceApi: (x: unknown) => x,
  ApiNotFound: class extends Error {},
}));

vi.mock("../src/server/modules/developer/checkouts", () => ({
  getCheckout: vi.fn(async () => ({ id: "inv-1", source: "api" })),
  toCheckout: (x: unknown) => x,
}));
vi.mock("../src/server/modules/invoices/invoices.service", () => ({
  voidInvoice: vi.fn(async (_o: string, id: string) => ({ id, status: "void" })),
}));
vi.mock("../src/server/modules/paymentLinks/paymentLinks.schema", () => ({
  amountInput: { parse: (v: unknown) => v },
}));
vi.mock("../src/server/modules/paymentLinks/paymentLinks.service", () => ({
  listMyLinks: vi.fn(async () => [{ id: "link-1", title: "Old", description: null, amountMinor: "100", active: true }]),
  updateLink: vi.fn(async (_o: string, input: any) => ({ ...input, active: true })),
  setLinkArchived: vi.fn(async (_o: string, input: any) => ({ id: input.id, active: !input.archived })),
}));

import { POST as voidCheckout } from "../src/app/api/v1/checkouts/[id]/void/route";
import { POST as updateLink } from "../src/app/api/v1/payment_links/[id]/route";

describe("idempotent mutation routes", () => {
  beforeEach(() => { state.calls = []; });

  it("wraps checkout void in idempotent()", async () => {
    const res = await voidCheckout(new Request("https://merchant.test/api/v1/checkouts/inv-1/void", { method: "POST" }), { params: Promise.resolve({ id: "inv-1" }) });
    expect(res.status).toBe(200);
    expect(state.calls[0]).toMatchObject({ path: "/api/v1/checkouts/inv-1/void", payload: { id: "inv-1" } });
  });

  it("wraps payment link update in idempotent()", async () => {
    const res = await updateLink(new Request("https://merchant.test/api/v1/payment_links/link-1", { method: "POST", body: JSON.stringify({ title: "New" }), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "link-1" }) });
    expect(res.status).toBe(200);
    expect(state.calls[0].path).toBe("/api/v1/payment_links/link-1");
    expect(state.calls[0].payload).toMatchObject({ id: "link-1", title: "New" });
  });
});
