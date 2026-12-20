import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  webhook: null as { url: string; secret: string } | null,
  calls: [] as { method: string; path: string; payload: unknown }[],
}));

type MockContext = {
  owner: string;
  keyId: string;
  origin: string;
  url: URL;
  body: unknown;
  note: (detail: Record<string, unknown>) => void;
  idempotent: (
    payload: unknown,
    operation: (tx: unknown) => Promise<unknown>,
  ) => Promise<unknown>;
};

vi.mock("../src/server/modules/developer/api", () => ({
  api: async (
    request: Request,
    work: (ctx: MockContext) => Promise<unknown>,
    status = 200,
  ) => {
    const body = await request.json().catch(() => undefined);
    const result = await work({
      owner: "owner-1",
      keyId: "key-1",
      origin: "https://merchant.test",
      url: new URL(request.url),
      body,
      note: vi.fn(),
      idempotent: async (
        payload: unknown,
        operation: (tx: unknown) => Promise<unknown>,
      ) => {
        state.calls.push({
          method: request.method,
          path: new URL(request.url).pathname,
          payload,
        });
        return operation({ tx: true });
      },
    });
    return Response.json(result, { status });
  },
}));

vi.mock("../src/server/modules/developer/developer.service", () => ({
  getWebhook: vi.fn(async () => state.webhook),
  setWebhook: vi.fn(async (_owner: string, url: string) => {
    state.webhook = { url, secret: "whsec_set" };
    return { url, secret: "whsec_set" };
  }),
  deleteWebhook: vi.fn(async () => {
    state.webhook = null;
  }),
  rotateWebhookSecret: vi.fn(async () => ({ secret: "whsec_rotated" })),
}));

import { POST as rotate } from "../src/app/api/v1/webhook/rotate/route";
import { DELETE, GET, PUT } from "../src/app/api/v1/webhook/route";
import {
  deleteWebhook,
  getWebhook,
  rotateWebhookSecret,
  setWebhook,
} from "../src/server/modules/developer/developer.service";

const req = (path: string, method: string, body?: unknown) =>
  new Request(`https://merchant.test${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("webhook management API", () => {
  beforeEach(() => {
    state.webhook = null;
    state.calls = [];
    vi.clearAllMocks();
  });

  it("reads the endpoint without ever returning its secret", async () => {
    state.webhook = { url: "https://app.test/hook", secret: "whsec_set" };
    const res = await GET(req("/api/v1/webhook", "GET"));
    expect(await res.json()).toEqual({ url: "https://app.test/hook" });
    expect(getWebhook).toHaveBeenCalledWith("owner-1");
  });

  it("sets the endpoint through an idempotent write", async () => {
    const res = await PUT(
      req("/api/v1/webhook", "PUT", { url: "https://app.test/hook" }),
    );
    expect(await res.json()).toEqual({ url: "https://app.test/hook" });
    expect(setWebhook).toHaveBeenCalledWith("owner-1", "https://app.test/hook");
    expect(state.calls).toEqual([
      {
        method: "PUT",
        path: "/api/v1/webhook",
        payload: { url: "https://app.test/hook" },
      },
    ]);
  });

  it("deletes the endpoint through an idempotent write", async () => {
    const res = await DELETE(req("/api/v1/webhook", "DELETE"));
    expect(await res.json()).toEqual({ deleted: true });
    expect(deleteWebhook).toHaveBeenCalledWith("owner-1");
    expect(state.calls[0]).toMatchObject({
      method: "DELETE",
      path: "/api/v1/webhook",
      payload: {},
    });
  });

  it("returns the rotated secret at the top level, once", async () => {
    const res = await rotate(req("/api/v1/webhook/rotate", "POST"));
    expect(await res.json()).toEqual({ secret: "whsec_rotated" });
    expect(rotateWebhookSecret).toHaveBeenCalledWith("owner-1");
    expect(state.calls[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/webhook/rotate",
      payload: {},
    });
  });
});
