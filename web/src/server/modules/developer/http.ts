import "server-only";
import { randomBytes } from "node:crypto";
import { getServerEnv } from "../../../env.server";
import { type Scope, scopeFor } from "../../../features/developer/scopes";
import { negotiateApiVersion } from "../../../features/developer/version";
import { auditLog, getDb } from "../../db/client";
import { exhausted, rateLimit } from "../../lib/rateLimit";
import { authenticateApiKey } from "./developer.service";

// Shared plumbing for the merchant REST API (/api/v1/*): who is calling,
// whether their key may do this, how fast, and what is written down after.

/** Requests a key may make in a minute, and the stricter count for moving money. */
export const LIMITS = {
  perMinute: 120,
  movesPerMinute: 10,
  /** Failed authentications from one address before it is made to wait. */
  failuresPerAddress: 30,
  failureWindowMs: 10 * 60_000,
  /** The largest body any route accepts. A whole invoice is a few KiB. */
  maxBodyBytes: 64 * 1024,
} as const;

/** Every API answer: never cached by anything between us and the caller. */
const NO_STORE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export const apiError = (
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
) =>
  Response.json(
    { error: { code, message } },
    { status, headers: { ...NO_STORE, ...headers } },
  );

export const apiJson = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: NO_STORE });

export function publicOrigin(request: Request): string {
  return (getServerEnv().APP_URL || new URL(request.url).origin).replace(
    /\/$/,
    "",
  );
}

function addressOf(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  return (
    xff?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown"
  );
}

export type Caller = {
  owner: string;
  keyId: string;
  scopes: Scope[];
  /** The scope this request needed. */
  scope: Scope;
};

/**
 * The calling merchant, or an error Response to return as is. The scope a
 * request needs comes from its method and path, so a route cannot forget
 * to ask for one.
 */
export async function authorize(request: Request): Promise<Caller | Response> {
  const version = negotiateApiVersion(request.headers.get("claus-version"));
  if (!version.ok)
    return apiError(
      400,
      "unsupported_version",
      `Unsupported Claus-Version. Supported version: 2026-12-18.`,
    );
  const from = `api-fail:${addressOf(request)}`;
  if (await exhausted(from, LIMITS.failuresPerAddress))
    return apiError(
      429,
      "rate_limited",
      "Too many failed attempts from this address; wait a few minutes.",
      { "retry-after": "600" },
    );
  const auth = await authenticateApiKey(request.headers.get("authorization"));
  if (!auth) {
    await rateLimit(from, LIMITS.failuresPerAddress, LIMITS.failureWindowMs);
    return apiError(
      401,
      "unauthorized",
      "Send `Authorization: Bearer claus_sk_…` with a key that is not revoked or expired.",
    );
  }
  const scope = scopeFor(request.method, new URL(request.url).pathname);
  if (!auth.scopes.includes(scope))
    return apiError(
      403,
      "insufficient_scope",
      `This key may ${auth.scopes.join(" and ")}, and this request needs "${scope}". Make a key with that scope in Developers → API keys.`,
    );
  const limited = await rateLimit(
    `api:${auth.keyId}`,
    LIMITS.perMinute,
    60_000,
  );
  const moves =
    scope === "move"
      ? await rateLimit(`api-move:${auth.keyId}`, LIMITS.movesPerMinute, 60_000)
      : limited;
  if (!limited.ok || !moves.ok)
    return apiError(429, "rate_limited", "Too many requests; slow down.", {
      "retry-after": String(
        Math.ceil(Math.max(limited.retryAfterMs, moves.retryAfterMs) / 1000),
      ),
    });
  return { ...auth, scope };
}

export class BodyTooLargeError extends Error {}

/** The body as JSON (undefined when empty), refusing one over the limit. */
export async function readBody(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > LIMITS.maxBodyBytes) throw new BodyTooLargeError();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > LIMITS.maxBodyBytes)
    throw new BodyTooLargeError();
  return text ? (JSON.parse(text) as unknown) : undefined;
}

/**
 * Writes down a call that changed something, under the key that made it,
 * so the owner can see what an integration or an agent did and revoke the
 * right key. The body is not stored: it may hold a client's details.
 */
export async function recordCall(
  caller: Caller,
  request: Request,
  status: number,
  detail: Record<string, unknown> = {},
) {
  if (request.method === "GET" || request.method === "HEAD") return;
  try {
    await getDb()
      .insert(auditLog)
      .values({
        id: randomBytes(12).toString("hex"),
        owner: caller.owner,
        proposalId: null,
        action: `api.${caller.scope}`,
        actor: `api_key:${caller.keyId}`,
        detail: {
          method: request.method,
          path: new URL(request.url).pathname,
          status,
          ...detail,
        },
      });
  } catch (e) {
    // The call already happened; failing to note it must not undo the answer.
    console.error("[api/v1] audit", e);
  }
}
