import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { marketWords } from "../src/features/gaian/status";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// Verification with Gaian against a real Postgres, with only fetch stubbed in
// Gaian's place. What it holds: one Gaian user per owner however many clicks;
// status is read from /markets and nothing personal is ever asked for or
// kept; a fresh link each time, never stored or logged; and an old reading
// is shown as old when Gaian does not answer.

const available = await postgresAvailable();

type Call = { method: string; path: string; body: string | undefined };
let calls: Call[] = [];
let markets: Record<string, unknown> = {
  VN: { status: "NOT_STARTED" },
  BR: { status: "PENDING" },
};
let created = 0;
let failMarkets = false;

function gaianStub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      calls.push({
        method: init.method ?? "GET",
        path: pathname,
        body: init.body as string | undefined,
      });
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status });
      if (init.method === "POST" && pathname === "/api/v2/users") {
        // Slow, so two clicks at once really do overlap.
        await new Promise((r) => setTimeout(r, 50));
        created += 1;
        return json(200, {
          requestId: "r",
          data: { userId: `gaian-user-${created}` },
        });
      }
      if (pathname.endsWith("/markets")) {
        if (failMarkets) return json(503, { message: "down" });
        return json(200, { requestId: "r", data: { markets } });
      }
      if (pathname.endsWith("/kyc-url"))
        return json(200, {
          requestId: "r",
          data: { url: "https://kyc.didit.me/session/abc" },
        });
      return json(404, { message: "not stubbed" });
    }),
  );
}

describe("marketWords", () => {
  it("says each state in words, and who can change a refusal", () => {
    expect(marketWords({ status: "APPROVED" }).ready).toBe(true);
    expect(marketWords({ status: "PENDING" }).words).toMatch(/checking/);
    expect(
      marketWords({ status: "REJECTED", rejectReason: "Document expired" })
        .words,
    ).toMatch(/Document expired.*support/);
    expect(
      marketWords({ status: "NOT_STARTED", action: "contact_support" }).words,
    ).toMatch(/has not opened this country/);
    expect(marketWords({ status: "NOT_STARTED" }).words).toBe(
      "Not verified yet.",
    );
  });
});

describe.skipIf(!available)("Gaian verification (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let schema: typeof import("../src/server/db/schema");
  let svc: typeof import("../src/server/modules/gaian/gaian.service");
  let temp: IsolatedDb;
  const owner = "cashier";

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.GAIAN_API_KEY = "gaian_pub_test";
    process.env.GAIAN_API_SECRET = "gaian_secret_test";
    process.env.APP_URL = "https://claus.example";
    db = await import("../src/server/db/client");
    schema = await import("../src/server/db/schema");
    svc = await import("../src/server/modules/gaian/gaian.service");
  }, 60_000);

  beforeEach(() => {
    calls = [];
    gaianStub();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    delete process.env.GAIAN_API_KEY;
    delete process.env.GAIAN_API_SECRET;
    delete process.env.APP_URL;
    await db?.closeDb();
    await temp?.dispose();
  });

  it("is not linked before the first Verify, and asks Gaian nothing", async () => {
    expect(await svc.verification(owner)).toEqual({
      available: true,
      sandbox: true,
      linked: false,
    });
    expect(calls).toHaveLength(0);
  });

  it("makes one Gaian user however many times Verify is pressed at once", async () => {
    const links = await Promise.all([
      svc.verificationLink(owner),
      svc.verificationLink(owner),
      svc.verificationLink(owner),
    ]);
    expect(links.map((l) => l.url)).toEqual(
      Array(3).fill("https://kyc.didit.me/session/abc"),
    );
    expect(calls.filter((c) => c.path === "/api/v2/users")).toHaveLength(1);
    const rows = await db.getDb().select().from(schema.gaianUsers);
    expect(rows).toHaveLength(1);
    expect(rows[0].gaianUserId).toBe("gaian-user-1");
  });

  it("asks for the link with a callback to Settings over https", async () => {
    await svc.verificationLink(owner);
    const kyc = calls.find((c) => c.path.endsWith("/kyc-url"));
    expect(kyc?.path).toBe("/api/v2/users/gaian-user-1/kyc-url");
    expect(JSON.parse(kyc?.body ?? "{}")).toEqual({
      callbackUrl: "https://claus.example/settings",
    });
  });

  it("never stores or logs the link, which is a session", async () => {
    const audit = await db.getDb().select().from(schema.auditLog);
    expect(audit.map((a) => a.action)).toContain("gaian.verify");
    expect(JSON.stringify(audit)).not.toContain("didit");
    expect(
      JSON.stringify(await db.getDb().select().from(schema.gaianUsers)),
    ).not.toContain("didit");
  });

  it("reads status from /markets only, never the personal record", async () => {
    markets = {
      VN: { status: "APPROVED" },
      BR: {
        status: "REJECTED",
        rejectReason: "Document expired",
        action: "contact_support",
      },
      PH: { status: "NOT_STARTED" },
      zz: { status: "APPROVED" }, // not a country code: dropped
      TH: { status: "SOMETHING" }, // not a status Gaian documents: dropped
      ID: { status: "PENDING", firstName: "Nguyen", dateOfBirth: "1990-01-15" },
    };
    const v = await svc.verification(owner);
    expect(v.available && v.linked).toBe(true);
    if (!v.available || !v.linked) return;
    expect(v.markets.map((m) => [m.country, m.status, m.ready])).toEqual([
      ["VN", "APPROVED", true],
      ["BR", "REJECTED", false],
      ["ID", "PENDING", false],
      ["PH", "NOT_STARTED", false],
    ]);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /api/v2/users/gaian-user-1/markets",
    ]);
    const [row] = await db.getDb().select().from(schema.gaianUsers);
    const stored = JSON.stringify(row.markets);
    expect(stored).not.toContain("Nguyen");
    expect(stored).not.toContain("1990");
    expect(row.markets?.BR).toEqual({
      status: "REJECTED",
      rejectReason: "Document expired",
      action: "contact_support",
    });
  });

  it("shows the last reading, and says it is old, when Gaian does not answer", async () => {
    failMarkets = true;
    const v = await svc.verification(owner);
    failMarkets = false;
    expect(v.available && v.linked && v.stale).toMatch(/trouble/);
    if (v.available && v.linked)
      expect(v.markets[0]).toMatchObject({ country: "VN", ready: true });
  });

  it("leaves the callback out when the app is not on https", async () => {
    process.env.APP_URL = "http://localhost:3000";
    await svc.verificationLink(owner);
    process.env.APP_URL = "https://claus.example";
    const kyc = calls.find((c) => c.path.endsWith("/kyc-url"));
    // No callback means no body at all, which is how the gateway signs {}.
    expect(kyc?.body).toBeUndefined();
  });

  it("refuses a link that is not https", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ data: { url: "http://evil.example" } }),
            { status: 200 },
          ),
      ),
    );
    await expect(svc.verificationLink(owner)).rejects.toThrow(
      /verification page/,
    );
  });
});
