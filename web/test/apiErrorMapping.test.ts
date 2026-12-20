import { describe, expect, it, vi } from "vitest";

vi.mock("../src/server/modules/developer/http", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../src/server/modules/developer/http")
    >();
  return {
    ...actual,
    authorize: vi.fn(async () => ({
      owner: "owner-1",
      keyId: "key-1",
      scopes: ["write"],
      scope: "write",
    })),
    readBody: vi.fn(async () => undefined),
    recordCall: vi.fn(),
  };
});

import { api } from "../src/server/modules/developer/api";
import {
  InvalidWebhookUrlError,
  WebhookNotFoundError,
} from "../src/server/modules/developer/developer.errors";

const request = (path: string) =>
  new Request(`https://merchant.test${path}`, { method: "POST" });

describe("API domain error mapping", () => {
  it("returns 400 for a refused webhook URL instead of a 500", async () => {
    const res = await api(request("/api/v1/webhook"), async () => {
      throw new InvalidWebhookUrlError();
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "invalid_request" },
    });
  });

  it("returns 404 when there is no webhook to rotate", async () => {
    const res = await api(request("/api/v1/webhook/rotate"), async () => {
      throw new WebhookNotFoundError();
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
  });
});
