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

/** Holds claim, mutation and stored response in one PostgreSQL transaction. */
export async function idempotent<T>(
  caller: { keyId: string },
  key: string,
  method: string,
  path: string,
  payload: unknown,
  work: (tx: Db) => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T }> {
  const db = getDb();
  const fingerprint = createHash("sha256")
    .update(`${method}\n${path}\n${canonical(payload)}`)
    .digest("hex");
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
      return { status: existing.status, body: existing.response as T };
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
