import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gaianSignature } from "../src/features/gaian/sign";
import { gaian } from "../src/server/modules/gaian/gaian.client";
import {
  GaianError,
  GaianOffError,
} from "../src/server/modules/gaian/gaian.errors";
import { cashOutRates } from "../src/server/modules/gaian/gaian.service";

// The client against a stubbed fetch: what it sends, and how each of Gaian's
// three error shapes becomes one GaianError with a sentence.

const KEY = "gaian_pub_test";
const SECRET = "gaian_secret_test";

type Seen = { url: string; init: RequestInit };
let seen: Seen[] = [];

function answer(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(
        typeof body === "string" ? body : JSON.stringify(body),
        {
          status,
        },
      );
    }),
  );
}

beforeEach(() => {
  seen = [];
  process.env.GAIAN_API_KEY = KEY;
  process.env.GAIAN_API_SECRET = SECRET;
  delete process.env.GAIAN_API_URL;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GAIAN_API_KEY;
  delete process.env.GAIAN_API_SECRET;
});

const header = (s: Seen, name: string) =>
  (s.init.headers as Record<string, string>)[name];

describe("gaian()", () => {
  it("signs exactly the bytes it sends, and sends X-Request-ID", async () => {
    answer(200, { success: true, data: { quoteId: "q" } });
    await gaian("POST", "/api/v2/quote", {
      body: { userId: "u", amount: 1, chainId: 148 },
    });
    const s = seen[0];
    expect(s.url).toBe("https://sandbox.gaian.network/api/v2/quote");
    expect(s.init.body).toBe('{"amount":1,"chainId":148,"userId":"u"}');
    expect(header(s, "X-Request-ID")).toMatch(/^[0-9a-f-]{36}$/);
    expect(header(s, "X-Gaian-Key")).toBe(KEY);
    expect(header(s, "X-Gaian-Signature")).toBe(
      gaianSignature({
        apiKey: KEY,
        secret: SECRET,
        method: "POST",
        path: "/api/v2/quote",
        query: "",
        body: s.init.body as string,
        timestamp: header(s, "X-Gaian-Timestamp"),
      }),
    );
  });

  it("signs the query string it puts in the URL", async () => {
    answer(200, { success: true, data: {} });
    await gaian("GET", "/api/v2/exchange-rate", {
      query: { country: "VN", skip: undefined },
    });
    const s = seen[0];
    expect(s.url).toBe(
      "https://sandbox.gaian.network/api/v2/exchange-rate?country=VN",
    );
    expect(s.init.body).toBeUndefined();
    expect(header(s, "X-Gaian-Signature")).toBe(
      gaianSignature({
        apiKey: KEY,
        secret: SECRET,
        method: "GET",
        path: "/api/v2/exchange-rate",
        query: "country=VN",
        body: "",
        timestamp: header(s, "X-Gaian-Timestamp"),
      }),
    );
  });

  it("unwraps both success envelopes to their data", async () => {
    answer(200, { requestId: "r", data: { userId: "u1" } });
    expect(await gaian("POST", "/api/v2/users")).toEqual({ userId: "u1" });
  });

  it("turns a payment error into its sentence and keeps the code", async () => {
    answer(403, {
      success: false,
      error: {
        code: "NATIONALITY_REQUIRED",
        message: "KYC nationality is required to transact",
      },
    });
    const e = await gaian("POST", "/api/v2/quote").catch((x) => x);
    expect(e).toBeInstanceOf(GaianError);
    expect(e.code).toBe("NATIONALITY_REQUIRED");
    expect(e.status).toBe(403);
    expect(e.message).toMatch(/verification first/);
  });

  it("reads the flat {message} shape, with a code from the status", async () => {
    answer(409, { message: "user already has KYC" });
    const e = await gaian("POST", "/api/v2/users/u/kyc").catch((x) => x);
    expect(e.code).toBe("CONFLICT");
  });

  it("refuses a 200 that says success: false", async () => {
    answer(200, {
      success: false,
      error: { code: "CONFLICT", message: "used" },
    });
    await expect(gaian("POST", "/api/v2/orders")).rejects.toBeInstanceOf(
      GaianError,
    );
  });

  it("says a 5xx or a non-JSON page plainly, without passing it on", async () => {
    answer(502, "<html>Bad gateway</html>");
    const e = await gaian("GET", "/api/v2/exchange-rate").catch((x) => x);
    expect(e.message).toMatch(/having trouble/);
    expect(e.message).not.toMatch(/html/i);
  });

  it("says when Gaian could not be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const e = await gaian("GET", "/api/v2/exchange-rate").catch((x) => x);
    expect(e.code).toBe("NETWORK_ERROR");
  });

  it("is off without a key pair, and never calls out", async () => {
    delete process.env.GAIAN_API_SECRET;
    answer(200, {});
    await expect(gaian("GET", "/api/v2/exchange-rate")).rejects.toBeInstanceOf(
      GaianOffError,
    );
    expect(seen).toHaveLength(0);
  });
});

describe("cashOutRates", () => {
  it("lists what Gaian quotes, by name, and leaves out what it cannot read", async () => {
    answer(200, {
      success: true,
      data: {
        indicativeOnly: true,
        rates: [
          {
            country: "VN",
            fiatCurrency: "VND",
            settlementCurrency: "USDC",
            exchangeRate: "25805.0000",
            capturedAt: "t",
          },
          {
            country: "BR",
            fiatCurrency: "BRL",
            settlementCurrency: "USDC",
            exchangeRate: "5.3500",
            capturedAt: "t",
          },
          {
            country: "XX",
            fiatCurrency: "XXX",
            settlementCurrency: "USDC",
            exchangeRate: "n/a",
            capturedAt: "t",
          },
        ],
      },
    });
    const r = await cashOutRates();
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.sandbox).toBe(true);
    expect(r.rates.map((x) => [x.name, x.currency, x.rateE7])).toEqual([
      ["Brazil", "BRL", "53500000"],
      ["Vietnam", "VND", "258050000000"],
    ]);
    expect(r.unreadable).toEqual(["XX"]);
  });

  it("says Gaian's refusal instead of throwing, so Markets still loads", async () => {
    answer(401, { message: "Signature verification failed" });
    const r = await cashOutRates();
    expect(r).toEqual({
      available: false,
      reason: expect.stringMatching(/key/),
    });
  });

  it("says it is not set up without keys", async () => {
    delete process.env.GAIAN_API_KEY;
    expect((await cashOutRates()).available).toBe(false);
  });
});
