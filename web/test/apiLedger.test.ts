import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as entries } from "../src/app/api/v1/ledger/entries/route";
import { GET as summary } from "../src/app/api/v1/ledger/summary/route";
import { scopeFor } from "../src/features/developer/scopes";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

describe("ledger REST read routes", () => {
  it("requires read scope for both endpoints", () => {
    expect(scopeFor("GET", "/api/v1/ledger/summary")).toBe("read");
    expect(scopeFor("GET", "/api/v1/ledger/entries")).toBe("read");
  });

  it("requires authentication on both endpoints", async () => {
    for (const handler of [summary, entries]) {
      const response = await handler(
        new Request("https://claus.test/api/v1/ledger/entries"),
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        error: { code: "unauthorized" },
      });
    }
  });
});

const available = await postgresAvailable();
describe.skipIf(!available)("ledger REST data (Postgres)", () => {
  let temp: IsolatedDb;
  let db: typeof import("../src/server/db/client");
  let developer: typeof import("../src/server/modules/developer/developer.service");
  const owner = "ledgerapi";
  let key: string;

  const request = (path: string) =>
    new Request(`https://claus.test${path}`, {
      headers: {
        authorization: `Bearer ${key}`,
        "x-forwarded-for": "203.0.113.7",
      },
    });

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.APP_URL = "https://claus.test";
    db = await import("../src/server/db/client");
    developer = await import(
      "../src/server/modules/developer/developer.service"
    );
    key = (await developer.createApiKey(owner, "read", { scopes: ["read"] }))
      .key;
    const ledger = await import("../src/server/modules/ledger/ledger.service");
    await ledger.post({ id: "api-ledger-a", kind: "capture", owner }, [
      { account: ledger.account.stellarUsdc(), debitMinor: 123n },
      { account: ledger.account.inFlight(owner), creditMinor: 123n },
    ]);
    await ledger.post(
      { id: "api-ledger-b", kind: "capture", owner: "stranger" },
      [
        { account: ledger.account.stellarUsdc(), debitMinor: 900n },
        { account: ledger.account.inFlight("stranger"), creditMinor: 900n },
      ],
    );
  }, 60_000);

  afterAll(async () => {
    delete process.env.APP_URL;
    await db?.closeDb();
    await temp?.dispose();
  });

  it("returns only this owner's summary and documented fields", async () => {
    const response = await summary(request("/api/v1/ledger/summary"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ object: "ledger_summary", currency: "USD" });
    expect(body.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          account: `in_flight:${owner}`,
          balance_minor: "123",
        }),
      ]),
    );
    expect(
      body.accounts.every(
        (row: { owner: string | null }) => row.owner === owner,
      ),
    ).toBe(true);
    expect(JSON.stringify(body)).not.toContain("stranger");
  });

  it("returns the requested entry page, capped at 100, with no other owner's rows", async () => {
    const response = await entries(
      request("/api/v1/ledger/entries?limit=1000&offset=0"),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      object: "list",
      has_more: false,
      limit: 100,
      offset: 0,
    });
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({
      id: expect.any(String),
      txn_id: "api-ledger-a",
      kind: "capture",
      ref: null,
      memo: null,
      account: expect.any(String),
      debit_minor: expect.any(String),
      credit_minor: expect.any(String),
      currency: "USD",
      created_at: expect.any(String),
    });
    expect(JSON.stringify(body)).not.toContain("stranger");
  });

  it("uses offset and reports another page", async () => {
    const body = await (
      await entries(request("/api/v1/ledger/entries?limit=1&offset=1"))
    ).json();
    expect(body).toMatchObject({
      object: "list",
      limit: 1,
      offset: 1,
      has_more: true,
    });
    expect(body.data).toHaveLength(1);
  });

  it("rejects malformed pagination parameters", async () => {
    expect(
      (await entries(request("/api/v1/ledger/entries?limit=wat"))).status,
    ).toBe(400);
    expect(
      (await entries(request("/api/v1/ledger/entries?offset=-1"))).status,
    ).toBe(400);
  });
});
