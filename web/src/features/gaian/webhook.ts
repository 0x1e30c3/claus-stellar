import { createHmac, timingSafeEqual } from "node:crypto";

// A delivery from Gaian is believed only if it is signed and recent.
//
// The signature is `sha256=<hex HMAC(secret, "{timestamp}.{raw body}")>`,
// over the raw bytes as they arrived — never a re-serialised parse, which
// can reorder keys and break the check. A signature proves who sent it, not
// when, so a timestamp outside the window is refused as a replay.

/** Five minutes either way: Gaian's clock and ours are not the same clock. */
export const WEBHOOK_WINDOW_SECONDS = 300;

export type WebhookCheck = { ok: true } | { ok: false; reason: string };

export function verifyGaianWebhook(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowSeconds: number;
}): WebhookCheck {
  const { secret, timestamp, signature, rawBody, nowSeconds } = input;
  if (!timestamp || !/^\d{1,12}$/.test(timestamp))
    return { ok: false, reason: "missing timestamp" };
  if (!signature?.startsWith("sha256="))
    return { ok: false, reason: "missing signature" };
  if (Math.abs(nowSeconds - Number(timestamp)) > WEBHOOK_WINDOW_SECONDS)
    return { ok: false, reason: "stale timestamp" };
  const expected = `sha256=${createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length || !timingSafeEqual(a, b))
    return { ok: false, reason: "bad signature" };
  return { ok: true };
}

/**
 * The one thing an order event may change: its status. Everything else in
 * the payload is Gaian's restatement of what we already hold from the quote.
 */
export function readOrderEvent(
  body: unknown,
): { orderId: string; status: number; statusLabel: string } | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.orderId !== "string" || !b.orderId) return null;
  if (typeof b.status !== "number" || !Number.isInteger(b.status)) return null;
  return {
    orderId: b.orderId.slice(0, 100),
    status: b.status,
    statusLabel:
      typeof b.statusLabel === "string" ? b.statusLabel.slice(0, 40) : "",
  };
}

/**
 * A user event carries a name, birth date and ID number. Only the user id
 * is read out of it — it says *whose* status to read again, from /markets —
 * and nothing else in it is kept, logged or passed on.
 */
export function readUserEvent(body: unknown): { userId: string } | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.userId !== "string" || !b.userId) return null;
  return { userId: b.userId.slice(0, 100) };
}
