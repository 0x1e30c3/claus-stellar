import { describe, expect, it } from "vitest";
import { GET } from "../src/app/api/v1/balances/route";
import { negotiateApiVersion } from "../src/features/developer/version";

describe("Claus API version negotiation", () => {
  it("uses the current version when no version is requested", () => {
    expect(negotiateApiVersion(null)).toEqual({
      ok: true,
      version: "2026-12-18",
    });
  });

  it("accepts only the current supported version", () => {
    expect(negotiateApiVersion("2026-12-18")).toEqual({
      ok: true,
      version: "2026-12-18",
    });
    expect(negotiateApiVersion("1900-01-01")).toEqual({ ok: false });
  });

  it("rejects an unsupported version before attempting API key authentication", async () => {
    const response = await GET(
      new Request("https://claus.test/api/v1/balances", {
        headers: { "Claus-Version": "1900-01-01" },
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "unsupported_version" },
    });
  });

  it("preserves current route behavior when the version header is omitted", async () => {
    const response = await GET(
      new Request("https://claus.test/api/v1/balances"),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthorized" },
    });
  });
});
