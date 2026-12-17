// @vitest-environment node
import {
  __resetRateLimit,
  exhausted,
  rateLimit,
} from "../src/server/lib/rateLimit";

beforeEach(() => __resetRateLimit());

describe("rateLimit, in memory", () => {
  it("allows up to the limit within a window, then blocks with a retry hint", async () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i += 1) {
      expect((await rateLimit("k", 5, 1000, t0)).ok).toBe(true);
    }
    const blocked = await rateLimit("k", 5, 1000, t0);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(1000);
  });

  it("resets once the window elapses", async () => {
    const t0 = 2_000_000;
    for (let i = 0; i < 5; i += 1) await rateLimit("k", 5, 1000, t0);
    expect((await rateLimit("k", 5, 1000, t0)).ok).toBe(false);
    // At the window boundary the allowance is fresh again.
    expect((await rateLimit("k", 5, 1000, t0 + 1000)).ok).toBe(true);
  });

  it("tracks keys independently (per-credential and per-IP don't bleed)", async () => {
    const t0 = 3_000_000;
    for (let i = 0; i < 5; i += 1) await rateLimit("a", 5, 1000, t0);
    expect((await rateLimit("a", 5, 1000, t0)).ok).toBe(false);
    expect((await rateLimit("b", 5, 1000, t0)).ok).toBe(true);
  });
});

describe("rateLimit, through Upstash", () => {
  // A tiny Redis: enough of INCR / PEXPIRE NX / PTTL / GET to be the store
  // every serverless instance shares.
  let counts: Map<string, number>;
  let ttls: Map<string, number>;
  let down: boolean;

  beforeEach(() => {
    counts = new Map();
    ttls = new Map();
    down = false;
    vi.stubEnv("KV_REST_API_URL", "https://kv.example/");
    vi.stubEnv("KV_REST_API_TOKEN", "t");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toBe("https://kv.example/pipeline");
        expect((init.headers as Record<string, string>).authorization).toBe(
          "Bearer t",
        );
        if (down) return new Response("no", { status: 503 });
        const cmds = JSON.parse(String(init.body)) as string[][];
        const out = cmds.map(([op, key, arg, flag]) => {
          if (op === "INCR") {
            const n = (counts.get(key) ?? 0) + 1;
            counts.set(key, n);
            return { result: n };
          }
          if (op === "PEXPIRE") {
            if (flag === "NX" && ttls.has(key)) return { result: 0 };
            ttls.set(key, Number(arg));
            return { result: 1 };
          }
          if (op === "PTTL") return { result: ttls.get(key) ?? -1 };
          if (op === "GET")
            return { result: counts.has(key) ? String(counts.get(key)) : null };
          return { error: `unknown ${op}` };
        });
        return Response.json(out);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("counts in the shared store, not in this process", async () => {
    for (let i = 0; i < 3; i += 1)
      expect((await rateLimit("k", 3, 60_000)).ok).toBe(true);
    const blocked = await rateLimit("k", 3, 60_000);
    expect(blocked).toEqual({ ok: false, retryAfterMs: 60_000 });
    expect(counts.get("rl:k")).toBe(4);
    // Another instance (empty memory) sees the same count.
    __resetRateLimit();
    expect((await rateLimit("k", 3, 60_000)).ok).toBe(false);
    expect(await exhausted("k", 3)).toBe(true);
    expect(await exhausted("other", 3)).toBe(false);
  });

  it("starts the window once, so traffic cannot push it back", async () => {
    await rateLimit("k", 10, 60_000);
    ttls.set("rl:k", 5_000); // time has passed
    await rateLimit("k", 10, 60_000);
    expect(ttls.get("rl:k")).toBe(5_000);
  });

  it("still limits, in memory, when the store is down", async () => {
    down = true;
    for (let i = 0; i < 2; i += 1)
      expect((await rateLimit("k", 2, 60_000)).ok).toBe(true);
    expect((await rateLimit("k", 2, 60_000)).ok).toBe(false);
  });
});
