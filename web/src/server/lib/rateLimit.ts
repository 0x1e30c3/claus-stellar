import "server-only";
import { getServerEnv } from "../../env.server";

/**
 * Fixed-window rate limits.
 *
 * On a single long-lived process (Docker, `next dev`) a Map in memory is the
 * whole truth. On Vercel it is not: every serverless instance has its own
 * memory, so a limit held there is a limit per instance and a determined
 * caller simply lands on another one. With Upstash configured (the Vercel
 * integration sets `KV_REST_API_URL`/`KV_REST_API_TOKEN`; Upstash's own names
 * work too) the count lives in Redis and every instance reads the same one.
 *
 * If Redis cannot be reached the request is counted in memory instead of
 * being let through unchecked or refused outright: a store being down must
 * not stop payments, and it must not switch the limits off either.
 */

type Window = { count: number; resetAt: number };

const buckets = new Map<string, Window>();

export type RateLimitResult = { ok: boolean; retryAfterMs: number };

type Store = { url: string; token: string };

function store(): Store | null {
  const env = getServerEnv();
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

const PREFIX = "rl:";

async function pipeline(
  s: Store,
  commands: (string | number)[][],
): Promise<unknown[]> {
  const res = await fetch(`${s.url}/pipeline`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${s.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(commands),
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error(`Upstash answered ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  const failed = out.find((r) => r.error);
  if (failed) throw new Error(`Upstash: ${failed.error}`);
  return out.map((r) => r.result);
}

/** Counts one use of `key` and says whether it was within `limit`. */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const s = store();
  if (s) {
    try {
      const k = PREFIX + key;
      // INCR, then start the window only if this use created the key (NX),
      // so a busy key's window is never pushed back by its own traffic.
      const [count, , ttl] = await pipeline(s, [
        ["INCR", k],
        ["PEXPIRE", k, windowMs, "NX"],
        ["PTTL", k],
      ]);
      const left = Number(ttl) > 0 ? Number(ttl) : windowMs;
      return Number(count) > limit
        ? { ok: false, retryAfterMs: left }
        : { ok: true, retryAfterMs: 0 };
    } catch {
      // fall through to memory
    }
  }
  return inMemory(key, limit, windowMs, now);
}

/** Whether `key` has used up its window, without counting this as a use. */
export async function exhausted(
  key: string,
  limit: number,
  now: number = Date.now(),
): Promise<boolean> {
  const s = store();
  if (s) {
    try {
      const [count] = await pipeline(s, [["GET", PREFIX + key]]);
      return Number(count ?? 0) >= limit;
    } catch {
      // fall through to memory
    }
  }
  const w = buckets.get(key);
  return !!w && now < w.resetAt && w.count >= limit;
}

function inMemory(
  key: string,
  limit: number,
  windowMs: number,
  now: number,
): RateLimitResult {
  sweep(now);
  const w = buckets.get(key);
  if (!w || now >= w.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterMs: 0 };
  }
  if (w.count >= limit) return { ok: false, retryAfterMs: w.resetAt - now };
  w.count += 1;
  return { ok: true, retryAfterMs: 0 };
}

function sweep(now: number): void {
  if (buckets.size < 1024) return;
  for (const [key, w] of buckets) if (now >= w.resetAt) buckets.delete(key);
}

// Test-only: clear all windows between cases.
export function __resetRateLimit(): void {
  buckets.clear();
}
