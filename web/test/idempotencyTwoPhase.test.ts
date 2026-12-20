import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

const available = await postgresAvailable();

describe.skipIf(!available)("two-phase API idempotency (Postgres)", () => {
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

  it("keeps a committed pending claim recoverable after a crashed call", async () => {
    const caller = { keyId: "two-phase-key", owner: "merchant" };
    const work = vi.fn(async () => {
      // The effect happened, but the process died before recording it.
      throw new Error("crashed after submit");
    });
    const recover = vi.fn(async (payload: unknown) => ({
      status: 200,
      body: { status: "recovered", payload },
    }));
    const options = {
      pending: { status: 202, body: { status: "pending" } },
      recover,
    };
    const run = (payload: unknown) =>
      idempotency.idempotent(
        caller,
        "two-phase-token",
        "POST",
        "/api/v1/stellar/transactions/submit",
        payload,
        work,
        options,
      );

    await expect(run({ signed_xdr: "xdr" })).rejects.toThrow(
      "crashed after submit",
    );
    expect(work).toHaveBeenCalledTimes(1);
    expect(recover).not.toHaveBeenCalled();

    const recovered = await run({ signed_xdr: "xdr" });
    expect(recovered).toEqual({
      status: 200,
      body: { status: "recovered", payload: { signed_xdr: "xdr" } },
    });
    expect(work).toHaveBeenCalledTimes(1);
    expect(recover).toHaveBeenCalledTimes(1);

    // A later replay keeps the finished answer, not the pending one.
    expect(await run({ signed_xdr: "xdr" })).toEqual(recovered);
    expect(recover).toHaveBeenCalledTimes(1);

    await expect(run({ signed_xdr: "other" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_MISMATCH",
    });
    expect(db.getDb()).toBeDefined();
  });
});
