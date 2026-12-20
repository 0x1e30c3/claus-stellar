import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { type Db, getDb, idempotencyKeys } from "../../db/client";

export class IdempotencyMismatch extends Error {
  readonly code = "IDEMPOTENCY_MISMATCH";
}

export function hashIdempotencyKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function idempotencyKey(request: Request): string | null | Response {
  const key = request.headers.get("idempotency-key");
  if (key === null) return null;
  if (!/^[\x21-\x7e]{1,255}$/.test(key))
    return Response.json(
      {
        error: {
          code: "invalid_idempotency_key",
          message: "Idempotency-Key must be 1–255 visible ASCII characters.",
        },
      },
      { status: 400 },
    );
  return key;
}

export type IdempotencyResult<T> = { status: number; body: T };

/**
 * For work whose effect cannot be rolled back with the database — a signed
 * Stellar transaction — `pending` is written and committed *before* the
 * effect. A retry calls `recover`, which reads the chain and finishes the
 * record. Database-only work keeps the one-transaction path below.
 */
export type IdempotencyOptions<T> = {
  pending?: IdempotencyResult<unknown>;
  recover?: (payload: unknown) => Promise<IdempotencyResult<T> | null>;
};

export async function idempotent<T>(
  caller: { keyId: string },
  key: string,
  method: string,
  path: string,
  payload: unknown,
  work: (tx: Db) => Promise<IdempotencyResult<T>>,
  options: IdempotencyOptions<T> = {},
): Promise<IdempotencyResult<T>> {
  const db = getDb();
  const fingerprint = createHash("sha256")
    .update(`${method}\n${path}\n${canonical(payload)}`)
    .digest("hex");
  if (options.pending && options.recover)
    return outside(
      db,
      caller,
      key,
      method,
      path,
      fingerprint,
      payload,
      work,
      options as Required<IdempotencyOptions<T>>,
    );

  /** Holds claim, mutation and stored response in one PostgreSQL transaction. */
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(idempotencyKeys)
      .values({
        keyId: caller.keyId,
        idempotencyKey: hashIdempotencyKey(key),
        method,
        path,
        fingerprint,
      })
      .onConflictDoNothing()
      .returning({ keyId: idempotencyKeys.keyId });
    if (!inserted.length) {
      const [existing] = await tx
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.keyId, caller.keyId),
            eq(idempotencyKeys.idempotencyKey, hashIdempotencyKey(key)),
          ),
        )
        .for("update");
      if (
        !existing ||
        existing.fingerprint !== fingerprint ||
        existing.method !== method ||
        existing.path !== path
      )
        throw new IdempotencyMismatch();
      if (existing.status === null || existing.response === null)
        throw new Error("Incomplete idempotency record");
      return {
        status: existing.status,
        body: existing.response as T,
      };
    }
    const result = await work(tx as unknown as Db);
    await tx
      .update(idempotencyKeys)
      .set({ status: result.status, response: result.body })
      .where(
        and(
          eq(idempotencyKeys.keyId, caller.keyId),
          eq(idempotencyKeys.idempotencyKey, hashIdempotencyKey(key)),
        ),
      );
    return result;
  });
}

/** Two-phase path for an effect outside PostgreSQL's transaction. */
async function outside<T>(
  db: Db,
  caller: { keyId: string },
  key: string,
  method: string,
  path: string,
  fingerprint: string,
  payload: unknown,
  work: (tx: Db) => Promise<IdempotencyResult<T>>,
  options: Required<IdempotencyOptions<T>>,
): Promise<IdempotencyResult<T>> {
  const where = and(
    eq(idempotencyKeys.keyId, caller.keyId),
    eq(idempotencyKeys.idempotencyKey, hashIdempotencyKey(key)),
  );
  const finish = (result: IdempotencyResult<T>) =>
    db
      .update(idempotencyKeys)
      .set({ status: result.status, response: result.body })
      .where(where);

  // The claim is committed before the chain call. A crash after the call can
  // never leave the key without a record; a retry can always recover it.
  const claim = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(idempotencyKeys)
      .values({
        keyId: caller.keyId,
        idempotencyKey: hashIdempotencyKey(key),
        method,
        path,
        fingerprint,
      })
      .onConflictDoNothing()
      .returning({ keyId: idempotencyKeys.keyId });
    if (inserted.length) {
      await tx
        .update(idempotencyKeys)
        .set({ status: options.pending.status, response: options.pending.body })
        .where(where);
      return null;
    }
    const [existing] = await tx
      .select()
      .from(idempotencyKeys)
      .where(where)
      .for("update");
    if (
      !existing ||
      existing.fingerprint !== fingerprint ||
      existing.method !== method ||
      existing.path !== path
    )
      throw new IdempotencyMismatch();
    if (existing.status === null || existing.response === null)
      throw new Error("Incomplete idempotency record");
    return {
      status: existing.status,
      body: existing.response as T,
    };
  });

  if (claim) {
    if (claim.status !== options.pending.status) return claim;
    const recovered = await options.recover(payload);
    if (!recovered) return claim;
    await finish(recovered);
    return recovered;
  }

  try {
    const result = await work(db);
    await finish(result);
    return result;
  } catch (error) {
    // The pending claim stays: the retry reads the chain before deciding
    // whether to confirm the move or tell the caller to use a fresh key.
    throw error;
  }
}
