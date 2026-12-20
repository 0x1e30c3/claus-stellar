import { describe, expect, it } from "vitest";
import {
  apiError,
  requestIdOf,
  withRequestId,
} from "../src/server/modules/developer/http";

describe("API request ids", () => {
  it("uses a caller's id when one is supplied, trimmed", async () => {
    const request = new Request("https://claus.test/api/v1/balances", {
      headers: { "x-request-id": "  order-1042  " },
    });
    expect(requestIdOf(request)).toBe("order-1042");
  });

  it("makes one for callers who did not bring one", () => {
    const request = new Request("https://claus.test/api/v1/balances");
    expect(requestIdOf(request)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("puts the same id on an error's header and body", async () => {
    const response = await withRequestId(
      apiError(422, "refused", "No."),
      "req-1",
    );
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(await response.json()).toMatchObject({
      error: { code: "refused", request_id: "req-1" },
    });
  });

  it("keeps a body-less status body-less", async () => {
    const response = await withRequestId(
      new Response(null, { status: 204 }),
      "req-2",
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("x-request-id")).toBe("req-2");
    expect(await response.text()).toBe("");
  });
});
