import { createHmac } from "node:crypto";

// Gaian v2 request signing (developer.gaian.network/v2/authentication).
//
//   message   = apiKey + METHOD + path + query + canonicalBody + timestamp
//   signature = base64url(HMAC_SHA256(secret, message)), padding KEPT
//
// The gateway parses the body, sorts its top-level keys and re-serialises it
// compactly before verifying, so the body we sign is the body we send: one
// string, made once, by `canonicalBody`. Node's `digest("base64url")` drops
// the `=` padding and the gateway then refuses the signature, which is why
// this is base64 with two characters swapped instead.

/**
 * The JSON body as the gateway will re-serialise it, or "" for none. An empty
 * object counts as none: the sandbox verifies `{}` as an empty body, so `{}`
 * signed as "{}" is refused (found 2026-12-14, docs/GAIAN.md §2.5), and it is
 * then not sent at all.
 */
export function canonicalBody(
  body: Record<string, unknown> | null | undefined,
): string {
  if (!body || Object.keys(body).length === 0) return "";
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(body).sort()) sorted[k] = body[k];
  return JSON.stringify(sorted);
}

export function gaianSignature(input: {
  apiKey: string;
  secret: string;
  method: string;
  path: string;
  /** The raw query string, without the "?". */
  query: string;
  /** Exactly the bytes sent, from `canonicalBody`. */
  body: string;
  /** Unix seconds, as sent in X-Gaian-Timestamp. */
  timestamp: string;
}): string {
  const message =
    input.apiKey +
    input.method.toUpperCase() +
    input.path +
    input.query +
    input.body +
    input.timestamp;
  return createHmac("sha256", input.secret)
    .update(message)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}
