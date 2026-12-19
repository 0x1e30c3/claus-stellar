import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

const available = await postgresAvailable();
describe.skipIf(!available)("API idempotency (Postgres)", () => {
  let temp: IsolatedDb;
  let db: typeof import("../src/server/db/client");
  let idempotency: typeof import("../src/server/modules/developer/idempotency");
  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    db = await import("../src/server/db/client");
    idempotency = await import("../src/server/modules/developer/idempotency");
  });
  afterAll(async () => {
    await db?.closeDb();
    await temp?.dispose();
  });
  it("replays atomic result for concurrent equivalent calls; rejects fingerprint mismatch", async () => {
    const caller = { keyId: "idem-key", owner: "merchant" };
    let calls = 0;
    const run = (payload: unknown) =>
      idempotency.idempotent(
        caller,
        "idem-token",
        "POST",
        "/api/v1/checkouts",
        payload,
        async (tx) => {
          calls++;
          await tx.insert(db.invoices).values({
            id: `IDEMP${calls}`,
            owner: "merchant",
            number: `IDEMP-${calls}`,
            token: `token${calls}`,
            clientName: "Customer",
            clientEmail: null,
            items: [],
            totalMinor: "100",
            currency: "USD",
            notes: "",
            dueDate: "2030-01-01",
            status: "pending",
            source: "api",
            reference: null,
            fx: null,
            recurrence: "none",
            nextIssueAt: null,
            seriesNumber: `IDEMP-${calls}`,
            seriesIndex: 1,
            reminderSentAt: null,
            paidMinor: "0",
            paidReportedAt: null,
          });
          return { status: 201, body: { id: `IDEMP${calls}` } };
        },
      );
    const [a, b] = await Promise.all([
      run({ amount: "1.00" }),
      run({ amount: "1.00" }),
    ]);
    expect(a).toEqual(b);
    expect(calls).toBe(1);
    await expect(run({ amount: "2.00" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_MISMATCH",
    });
  });
});
