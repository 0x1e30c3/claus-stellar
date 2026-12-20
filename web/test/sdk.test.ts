import { describe, expect, it, vi } from "vitest";
import {
  API_VERSION,
  Claus,
  ClausError,
  constructEvent,
  SignatureError,
  stellarExplorerUrl,
  verifyWebhook,
} from "../../packages/js/src/index";
import { signWebhook } from "../src/features/developer/signature";
import { txUrl } from "../src/features/stellar/explorer";

// The SDK is the other half of this application, so it is tested against
// this application: the signature it accepts is the one the server
// produces, from the same function the server uses. A library that agrees
// only with itself is the way this goes wrong.

const SECRET = "whsec_test";
const NOW = 1_800_000_000;

const event = JSON.stringify({
  id: "evt_1",
  type: "checkout.paid",
  created: NOW,
  data: { id: "chk_1", object: "checkout", reference: "order_1042" },
});

describe("claus-sdk · webhooks", () => {
  it("verifies exactly what this server signs", async () => {
    const header = signWebhook(SECRET, event, NOW);
    expect(await verifyWebhook(SECRET, event, header, { now: NOW })).toBe(true);
  });

  it("rejects another secret, an edited body, and a replay", async () => {
    const header = signWebhook(SECRET, event, NOW);
    expect(await verifyWebhook("other", event, header, { now: NOW })).toBe(
      false,
    );
    expect(await verifyWebhook(SECRET, `${event} `, header, { now: NOW })).toBe(
      false,
    );
    expect(await verifyWebhook(SECRET, event, header, { now: NOW + 301 })).toBe(
      false,
    );
    expect(await verifyWebhook(SECRET, event, "garbage", { now: NOW })).toBe(
      false,
    );
    expect(await verifyWebhook(SECRET, event, null, { now: NOW })).toBe(false);
  });

  it("hands back the event only once it has checked it", async () => {
    const header = signWebhook(SECRET, event, NOW);
    const parsed = await constructEvent(SECRET, event, header, { now: NOW });
    expect(parsed.data.reference).toBe("order_1042");

    await expect(
      constructEvent(SECRET, event, "t=1,v1=00", { now: NOW }),
    ).rejects.toBeInstanceOf(SignatureError);
  });
});

describe("claus-sdk · checkouts", () => {
  const checkout = {
    id: "chk_1",
    object: "checkout",
    status: "open",
    amount: "25.00",
    amount_minor: "2500",
  };

  it("sends version and optional idempotency headers", async () => {
    const seen: RequestInit[] = [];
    const claus = new Claus({
      apiKey: "claus_sk_test",
      baseUrl: "https://pay.test",
      fetch: (async (_url: unknown, init: RequestInit) => {
        seen.push(init);
        return new Response(JSON.stringify(checkout), { status: 201 });
      }) as unknown as typeof fetch,
    });
    await claus.createCheckout(
      { amount: "25.00" },
      { idempotencyKey: "order-1" },
    );
    await claus.getCheckout("chk_1");
    expect(API_VERSION).toBe("2026-12-18");
    expect((seen[0].headers as Record<string, string>)["Claus-Version"]).toBe(
      "2026-12-18",
    );
    expect((seen[0].headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "order-1",
    );
    expect((seen[1].headers as Record<string, string>)["Claus-Version"]).toBe(
      API_VERSION,
    );
    expect(
      (seen[1].headers as Record<string, string>)["Idempotency-Key"],
    ).toBeUndefined();
  });

  it("sends the key and the body, and returns the checkout", async () => {
    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        expect(String(url)).toBe("https://pay.test/api/v1/checkouts");
        expect(init?.method).toBe("POST");
        const headers = (init?.headers ?? {}) as Record<string, string>;
        expect(headers.authorization).toBe("Bearer claus_sk_test");
        expect(JSON.parse(String(init?.body))).toMatchObject({
          amount: "25.00",
        });
        return new Response(JSON.stringify(checkout), { status: 201 });
      },
    );

    const claus = new Claus({
      apiKey: "claus_sk_test",
      // A trailing slash is the kind of thing that should not matter.
      baseUrl: "https://pay.test/",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const made = await claus.createCheckout({
      amount: "25.00",
      reference: "order_1042",
    });
    expect(made.amount_minor).toBe("2500");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("reports malformed API responses as a ClausError without leaking the body", async () => {
    const claus = new Claus({
      apiKey: "claus_sk_test",
      baseUrl: "https://pay.test",
      fetch: (async () =>
        new Response("upstream secret", {
          status: 502,
          headers: { "content-type": "text/html" },
        })) as unknown as typeof fetch,
    });

    await expect(
      claus.createCheckout({ amount: "25.00" }),
    ).rejects.toMatchObject({
      name: "ClausError",
      status: 502,
      code: "invalid_response",
      message: "Claus answered 502 with an invalid response.",
    });
  });

  it("turns the API's own error into one you can read", async () => {
    const claus = new Claus({
      apiKey: "claus_sk_test",
      baseUrl: "https://pay.test",
      fetch: (async () =>
        new Response(
          JSON.stringify({
            error: { code: "invalid_request", message: "Enter an amount." },
          }),
          { status: 400 },
        )) as unknown as typeof fetch,
    });
    await expect(claus.createCheckout({ amount: "" })).rejects.toMatchObject({
      name: "ClausError",
      status: 400,
      code: "invalid_request",
      message: "Enter an amount.",
    });
    expect(new ClausError(400, "x", "y")).toBeInstanceOf(Error);
  });

  it("escapes the id it is given rather than pasting it into a URL", async () => {
    const seen: string[] = [];
    const claus = new Claus({
      apiKey: "claus_sk_test",
      baseUrl: "https://pay.test",
      fetch: (async (url: string) => {
        seen.push(String(url));
        return new Response(JSON.stringify(checkout), { status: 200 });
      }) as unknown as typeof fetch,
    });
    await claus.getCheckout("../../admin");
    expect(seen[0]).toBe("https://pay.test/api/v1/checkouts/..%2F..%2Fadmin");
  });

  it("reads ledger summary and a paginated ledger-entry page", async () => {
    const seen: string[] = [];
    const claus = new Claus({
      apiKey: "claus_sk_test",
      baseUrl: "https://pay.test",
      fetch: (async (url: string | URL | Request) => {
        seen.push(String(url));
        return new Response(
          JSON.stringify({
            object: "ledger_summary",
            currency: "USD",
            accounts: [],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });
    await claus.getLedgerSummary();
    await claus.listLedgerEntries({ limit: 25, offset: 50 });
    expect(seen).toEqual([
      "https://pay.test/api/v1/ledger/summary",
      "https://pay.test/api/v1/ledger/entries?limit=25&offset=50",
    ]);
  });

  it("will not start without a key or a host", () => {
    expect(
      () => new Claus({ apiKey: "", baseUrl: "https://pay.test" }),
    ).toThrow(/API key/);
    expect(() => new Claus({ apiKey: "k", baseUrl: "" })).toThrow(/baseUrl/);
  });

  it("never sends a key in the clear, in a URL, or from a web page", () => {
    const key = "claus_sk_test";
    expect(
      () => new Claus({ apiKey: key, baseUrl: "http://pay.test" }),
    ).toThrow(/https/);
    expect(
      () => new Claus({ apiKey: key, baseUrl: "https://u:p@pay.test" }),
    ).toThrow(/not in the URL/);
    expect(
      () => new Claus({ apiKey: "sk_live_x", baseUrl: "https://pay.test" }),
    ).toThrow(/claus_sk_/);
    // Plain http to this machine is development, and allowed.
    expect(
      () => new Claus({ apiKey: key, baseUrl: "http://localhost:3000" }),
    ).not.toThrow();
    const g = globalThis as { document?: unknown };
    g.document = {};
    try {
      expect(
        () => new Claus({ apiKey: key, baseUrl: "https://pay.test" }),
      ).toThrow(/server/);
      expect(
        () =>
          new Claus({
            apiKey: key,
            baseUrl: "https://pay.test",
            dangerouslyAllowBrowser: true,
          }),
      ).not.toThrow();
    } finally {
      delete g.document;
    }
  });
});

describe("claus-sdk · stellarExplorerUrl", () => {
  const hash =
    "c7aeb0bc1873422caf90bcc18a109497f90f90d7bb64c790819a072049378d8e";

  it("links where the app itself links, on both networks", () => {
    expect(stellarExplorerUrl(hash)).toBe(txUrl("testnet", hash));
    expect(stellarExplorerUrl(hash, "mainnet")).toBe(txUrl("mainnet", hash));
  });

  it("refuses what is not a transaction hash rather than linking to it", () => {
    expect(() => stellarExplorerUrl("../../evil")).toThrow(TypeError);
    expect(() => stellarExplorerUrl(hash.slice(1))).toThrow(TypeError);
  });
});
