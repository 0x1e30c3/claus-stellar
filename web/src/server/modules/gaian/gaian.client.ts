import "server-only";
import { randomUUID } from "node:crypto";
import { getServerEnv } from "../../../env.server";
import { gaianSentence } from "../../../features/gaian/errors";
import { canonicalBody, gaianSignature } from "../../../features/gaian/sign";
import { GaianError, GaianOffError } from "./gaian.errors";

// The only file that talks to Gaian, so tests stub exactly this.
//
// Three things the docs do not say, found against the sandbox (docs/GAIAN.md §2.2):
// X-Request-ID is required, whatever the docs call it; the signed body and
// the sent body must be the same bytes; and there are three error shapes
// (payment `{success:false,error:{code,message}}`, user/KYC `{message}`, and
// the gateway's own `{message}` on 401/403/429), all normalised here into one
// GaianError whose message is already the sentence to show.

export type GaianConfig = { url: string; key: string; secret: string };

const SANDBOX = "https://sandbox.gaian.network";
const TIMEOUT_MS = 15_000;

/** Null without a key pair: then nothing here is reachable, and screens say so. */
export function gaianConfig(): GaianConfig | null {
  const env = getServerEnv();
  if (!env.GAIAN_API_KEY || !env.GAIAN_API_SECRET) return null;
  return {
    url: (env.GAIAN_API_URL || SANDBOX).replace(/\/+$/, ""),
    key: env.GAIAN_API_KEY,
    secret: env.GAIAN_API_SECRET,
  };
}

export const isSandbox = (c: GaianConfig) => c.url === SANDBOX;

const CODE_FOR_STATUS: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  402: "INSUFFICIENT_BALANCE",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
};

export async function gaian<T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  options: {
    query?: Record<string, string | undefined>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const c = gaianConfig();
  if (!c) throw new GaianOffError();
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(options.query ?? {}))
    if (v !== undefined) params.set(k, v);
  const query = params.toString();
  const body = canonicalBody(options.body);
  const timestamp = Math.floor(Date.now() / 1000).toString();

  let res: Response;
  try {
    res = await fetch(`${c.url}${path}${query ? `?${query}` : ""}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Gaian-Key": c.key,
        "X-Gaian-Timestamp": timestamp,
        "X-Gaian-Signature": gaianSignature({
          apiKey: c.key,
          secret: c.secret,
          method,
          path,
          query,
          body,
          timestamp,
        }),
        "X-Request-ID": randomUUID(),
      },
      body: body || undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new GaianError(
      "Gaian did not answer. Try again in a moment.",
      "NETWORK_ERROR",
      0,
    );
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: an HTML error page from a proxy, say. Handled below.
  }
  const o = (json ?? {}) as {
    success?: boolean;
    data?: unknown;
    message?: string;
    error?: { code?: string; message?: string };
  };

  if (res.ok && o.success !== false) return o.data as T;

  if (res.status >= 500)
    throw new GaianError(
      "Gaian is having trouble right now. Try again shortly.",
      o.error?.code ?? "SERVER_ERROR",
      res.status,
    );
  const code =
    o.error?.code ?? CODE_FOR_STATUS[res.status] ?? `HTTP_${res.status}`;
  const message = o.error?.message ?? o.message ?? "";
  throw new GaianError(gaianSentence(code, message), code, res.status);
}
