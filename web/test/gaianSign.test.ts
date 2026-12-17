import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { canonicalBody, gaianSignature } from "../src/features/gaian/sign";

// Gaian's signing recipe. The sandbox accepted requests signed this way on
// 2026-12-12 (docs/GAIAN.md §2.2); these hold the recipe down without a key.

const base = {
  apiKey: "gaian_pub_test",
  secret: "gaian_secret_test",
  method: "POST",
  path: "/api/v2/quote",
  query: "",
  timestamp: "1765500000",
};

describe("canonicalBody", () => {
  it("sorts the top-level keys and writes no spaces", () => {
    expect(canonicalBody({ userId: "u", amount: 250000, chainId: 148 })).toBe(
      '{"amount":250000,"chainId":148,"userId":"u"}',
    );
  });

  it("is empty for no body", () => {
    expect(canonicalBody(undefined)).toBe("");
    expect(canonicalBody(null)).toBe("");
  });

  it("treats an empty object as no body, as the gateway does", () => {
    // Signed as "{}", the sandbox answered 401; signed as "", 200 (§2.5).
    expect(canonicalBody({})).toBe("");
  });

  it("sorts only the top level, as the gateway does", () => {
    expect(canonicalBody({ b: { z: 1, a: 2 }, a: 1 })).toBe(
      '{"a":1,"b":{"z":1,"a":2}}',
    );
  });
});

describe("gaianSignature", () => {
  const body = canonicalBody({ qrString: "x", amount: 1 });

  it("matches the docs' openssl recipe, computed independently", () => {
    const message = `${base.apiKey}${base.method}${base.path}${base.query}${body}${base.timestamp}`;
    const viaOpenssl = execFileSync(
      "sh",
      [
        "-c",
        `printf '%s' "$MSG" | openssl dgst -sha256 -hmac "$SECRET" -binary | openssl base64 -A | tr '+/' '-_'`,
      ],
      { env: { ...process.env, MSG: message, SECRET: base.secret } },
    )
      .toString()
      .trim();
    expect(gaianSignature({ ...base, body })).toBe(viaOpenssl);
  });

  it("keeps the = padding the gateway insists on", () => {
    // A SHA-256 HMAC is 32 bytes: always 44 base64 characters ending in "=".
    const sig = gaianSignature({ ...base, body });
    expect(sig).toHaveLength(44);
    expect(sig.endsWith("=")).toBe(true);
    expect(sig).not.toMatch(/[+/]/);
  });

  it("changes with every part of the message", () => {
    const sig = gaianSignature({ ...base, body });
    expect(gaianSignature({ ...base, body, method: "GET" })).not.toBe(sig);
    expect(gaianSignature({ ...base, body, query: "a=1" })).not.toBe(sig);
    expect(gaianSignature({ ...base, body: `${body} ` })).not.toBe(sig);
    expect(gaianSignature({ ...base, body, timestamp: "1765500001" })).not.toBe(
      sig,
    );
  });

  it("uppercases the method", () => {
    expect(gaianSignature({ ...base, body, method: "post" })).toBe(
      gaianSignature({ ...base, body }),
    );
  });
});
