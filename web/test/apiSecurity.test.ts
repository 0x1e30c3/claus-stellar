import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { scopeFor } from "../src/features/developer/scopes";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// What keeps the merchant API safe to hand to an integration or an agent,
// each held against the real route handlers and a real database: a key does
// only what it was given, an expired key is a revoked key, guessing is slowed
// down, moving money is slower still, a body has a ceiling, every change is
// written down under the key that made it, and an API withdrawal can only go
// where this owner has already sent money by hand.

describe("which scope a request needs", () => {
  it("reads, writes, or moves, from the method and the path", () => {
    expect(scopeFor("GET", "/api/v1/invoices")).toBe("read");
    expect(scopeFor("POST", "/api/v1/invoices")).toBe("write");
    expect(scopeFor("POST", "/api/v1/checkouts/X/void")).toBe("write");
    expect(scopeFor("POST", "/api/v1/stellar/transactions")).toBe("move");
    expect(scopeFor("POST", "/api/v1/stellar/transactions/submit")).toBe(
      "move",
    );
  });
});

const available = await postgresAvailable();
const BASE = "https://claus.test";
const WALLET = "GCUJXKHGDYQ4Y2MCEXGQKFPUY3ZTLSKCYBDBCWJW6SCMNKZQ6CRLYO3X";
const PAID = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const STRANGER = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

describe("the Agent Skill's CLI", () => {
  it("will not send a key over plain http to another machine", async () => {
    const script = join(
      __dirname,
      "..",
      "..",
      "skills",
      "claus",
      "scripts",
      "claus.mjs",
    );
    const run = promisify(execFile)(process.execPath, [script, "balances"], {
      env: {
        ...process.env,
        CLAUS_BASE_URL: "http://claus.example",
        CLAUS_API_KEY: `claus_sk_000000000000_${"x".repeat(32)}`,
      },
    });
    await expect(run).rejects.toMatchObject({ code: 2 });
    await run.catch((e: { stderr: string }) =>
      expect(e.stderr).toMatch(/https/),
    );
  });
});

describe.skipIf(!available)("API security (Postgres)", () => {
  let temp: IsolatedDb;
  let db: typeof import("../src/server/db/client");
  let developer: typeof import("../src/server/modules/developer/developer.service");
  let stellar: typeof import("../src/server/modules/stellar/stellar.service");
  let resetLimits: () => void;
  const owner = "safeshop";

  const invoices = () => import("../src/app/api/v1/invoices/route");
  const checkouts = () => import("../src/app/api/v1/checkouts/route");
  const transactions = () =>
    import("../src/app/api/v1/stellar/transactions/route");
  const submit = () =>
    import("../src/app/api/v1/stellar/transactions/submit/route");

  const req = (
    path: string,
    key: string,
    init: RequestInit & { ip?: string } = {},
  ) =>
    new Request(`${BASE}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        "x-forwarded-for": init.ip ?? "203.0.113.7",
      },
    });

  const keyWith = async (
    scopes: ("read" | "write" | "move")[],
    lifetimeDays: 30 | null = null,
  ) =>
    (
      await developer.createApiKey(owner, scopes.join("+"), {
        scopes,
        lifetimeDays,
      })
    ).key;

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.APP_URL = BASE;
    db = await import("../src/server/db/client");
    developer = await import(
      "../src/server/modules/developer/developer.service"
    );
    stellar = await import("../src/server/modules/stellar/stellar.service");
    resetLimits = (await import("../src/server/lib/rateLimit"))
      .__resetRateLimit;
    await db.getDb().insert(db.stellarAccounts).values({
      owner,
      address: WALLET,
      rulesHash: "r",
      activationTx: "t",
    });
    await db
      .getDb()
      .insert(db.payouts)
      .values([
        {
          id: "p-paid",
          owner,
          senderBatchId: "b-paid",
          destination: PAID,
          amountMinor: "500",
          currency: "USD",
          status: "paid",
          rail: "stellar",
        },
        {
          // Waiting for a signature: spoken for, and not yet a known address.
          id: "p-pending",
          owner,
          senderBatchId: "b-pending",
          destination: STRANGER,
          amountMinor: "500",
          currency: "USD",
          status: "pending",
          rail: "stellar",
        },
      ]);
  }, 60_000);

  beforeEach(() => resetLimits());

  afterAll(async () => {
    delete process.env.APP_URL;
    await db?.closeDb();
    await temp?.dispose();
  });

  it("gives a new key no more than read and write unless asked", async () => {
    const made = await developer.createApiKey(owner, "plain");
    expect(made.scopes).toEqual(["read", "write"]);
    expect(made.expiresAt).toBeNull();
  });

  it("lets a read-only key read and nothing else", async () => {
    const key = await keyWith(["read"]);
    const read = await (await invoices()).GET(req("/api/v1/invoices", key));
    expect(read.status).toBe(200);

    const write = await (await invoices()).POST(
      req("/api/v1/invoices", key, { method: "POST", body: "{}" }),
    );
    expect(write.status).toBe(403);
    expect((await write.json()).error.code).toBe("insufficient_scope");
    // The original checkout route is held to the same rule.
    const checkout = await (await checkouts()).POST(
      req("/api/v1/checkouts", key, {
        method: "POST",
        body: JSON.stringify({ amount: "5.00" }),
      }),
    );
    expect(checkout.status).toBe(403);
  });

  it("keeps money moves behind their own scope", async () => {
    const key = await keyWith(["read", "write"]);
    const res = await (await transactions()).POST(
      req("/api/v1/stellar/transactions", key, {
        method: "POST",
        body: JSON.stringify({
          action: "withdraw",
          target: "merchant_payable",
          amount: "5.00",
        }),
      }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toMatch(/"move"/);
  });

  it("refuses an expired key exactly as it refuses a revoked one", async () => {
    const key = await keyWith(["read"], 30);
    const id = key.split("_")[2];
    await db
      .getDb()
      .update(db.apiKeys)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(db.eq(db.apiKeys.id, id));
    const res = await (await invoices()).GET(req("/api/v1/invoices", key));
    expect(res.status).toBe(401);
    const listed = await developer.listApiKeys(owner);
    expect(listed.find((k) => k.id === id)?.expired).toBe(true);
  });

  it("makes an address that keeps guessing wait, and leaves others alone", async () => {
    const wrong = `claus_sk_000000000000_${"x".repeat(32)}`;
    for (let i = 0; i < 30; i++) {
      const res = await (await invoices()).GET(
        req("/api/v1/invoices", wrong, { ip: "198.51.100.9" }),
      );
      expect(res.status).toBe(401);
    }
    const good = await keyWith(["read"]);
    // Even the right key waits from that address now...
    const locked = await (await invoices()).GET(
      req("/api/v1/invoices", good, { ip: "198.51.100.9" }),
    );
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBe("600");
    // ...and works from anywhere else.
    const elsewhere = await (await invoices()).GET(
      req("/api/v1/invoices", good, { ip: "198.51.100.10" }),
    );
    expect(elsewhere.status).toBe(200);
  });

  it("allows far fewer money moves a minute than reads", async () => {
    const key = await keyWith(["read", "move"]);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await (await transactions()).POST(
        req("/api/v1/stellar/transactions", key, {
          method: "POST",
          body: JSON.stringify({
            action: "withdraw",
            target: "merchant_payable",
            amount: "1.00",
            to: STRANGER,
          }),
        }),
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("refuses a body over 64 KiB before reading it as JSON", async () => {
    const key = await keyWith(["write"]);
    const res = await (await invoices()).POST(
      req("/api/v1/invoices", key, {
        method: "POST",
        body: JSON.stringify({ notes: "x".repeat(70_000) }),
      }),
    );
    expect(res.status).toBe(413);
  });

  it("tells every cache in between not to keep an answer", async () => {
    const key = await keyWith(["read"]);
    const ok = await (await invoices()).GET(req("/api/v1/invoices", key));
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const refused = await (await invoices()).GET(
      req("/api/v1/invoices", "nonsense"),
    );
    expect(refused.headers.get("cache-control")).toBe("no-store");
  });

  it("writes every change down under the key that made it, without the body", async () => {
    const key = await keyWith(["write"]);
    const id = key.split("_")[2];
    const res = await (await invoices()).POST(
      req("/api/v1/invoices", key, {
        method: "POST",
        body: JSON.stringify({
          number: "SEC-1",
          client_name: "Secret Client Ltd",
          client_email: "private@example.com",
          due_date: "2027-01-31",
          items: [{ description: "Work", quantity: 1, unit_price: "10.00" }],
        }),
      }),
    );
    expect(res.status).toBe(201);
    // A refused attempt is written down too.
    await (await invoices()).POST(
      req("/api/v1/invoices", key, { method: "POST", body: "{}" }),
    );
    const rows = await db
      .getDb()
      .select()
      .from(db.auditLog)
      .where(db.eq(db.auditLog.actor, `api_key:${id}`));
    expect(rows.map((r) => r.detail?.status).sort()).toEqual([201, 400]);
    expect(rows.every((r) => r.owner === owner)).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/Secret Client|private@/);
  });

  it("knows only the owner's wallet and addresses actually paid", async () => {
    const known = await stellar.knownDestinations(owner);
    expect(known.has(WALLET)).toBe(true);
    expect(known.has(PAID)).toBe(true);
    // A pending release has not earned its address.
    expect(known.has(STRANGER)).toBe(false);
  });

  it("will not build an API withdrawal to a new address", async () => {
    const key = await keyWith(["move"]);
    const res = await (await transactions()).POST(
      req("/api/v1/stellar/transactions", key, {
        method: "POST",
        body: JSON.stringify({
          action: "withdraw",
          target: "merchant_payable",
          amount: "5.00",
          to: STRANGER,
        }),
      }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toMatch(/already paid/);
    // An address paid before gets past that rule (and then meets the rail,
    // which is off in this test).
    const paid = await (await transactions()).POST(
      req("/api/v1/stellar/transactions", key, {
        method: "POST",
        body: JSON.stringify({
          action: "withdraw",
          target: "merchant_payable",
          amount: "5.00",
          to: PAID,
        }),
      }),
    );
    expect(paid.status).not.toBe(422);
  });

  it("refuses a bad submission without sending anything", async () => {
    const key = await keyWith(["move"]);
    const res = await (await submit()).POST(
      req("/api/v1/stellar/transactions/submit", key, {
        method: "POST",
        body: JSON.stringify({
          action: "withdraw",
          signed_xdr: "A".repeat(60),
        }),
      }),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
