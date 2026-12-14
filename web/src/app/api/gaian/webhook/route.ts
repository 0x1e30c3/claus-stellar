import { getServerEnv } from "@/env.server";
import {
  readOrderEvent,
  readUserEvent,
  verifyGaianWebhook,
} from "@/features/gaian/webhook";
import {
  applyStatus,
  refreshMarketsFor,
} from "@/server/modules/gaian/gaian.orders";

// Gaian's deliveries. Believed only when signed with the endpoint's secret
// over the raw body and stamped within five minutes; then one thing is
// taken from each, and nothing else in it is kept, logged or passed on:
//
// - order.status.updated → the order's status, under the rule every path
//   shares (a finished order is never reopened, so a replay changes nothing);
// - user.status.updated → *whose* markets to read again. The payload carries
//   a name, birth date and ID number, and none of it is stored.
//
// Answers 2xx once handled, because Gaian retries anything else.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = getServerEnv().GAIAN_WEBHOOK_SECRET;
  if (!secret)
    return Response.json({ error: "not configured" }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 64 * 1024)
    return Response.json({ error: "too large" }, { status: 413 });
  const check = verifyGaianWebhook({
    secret,
    timestamp: request.headers.get("x-gaian-timestamp"),
    signature: request.headers.get("x-gaian-signature"),
    rawBody,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  if (!check.ok) return Response.json({ error: check.reason }, { status: 401 });

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "not json" }, { status: 400 });
  }
  const event = request.headers.get("x-gaian-event");
  if (event === "order.status.updated") {
    const o = readOrderEvent(body);
    if (o) await applyStatus(o.orderId, o.status, o.statusLabel);
  } else if (event === "user.status.updated") {
    const u = readUserEvent(body);
    if (u) await refreshMarketsFor(u.userId);
  }
  return Response.json({ ok: true });
}
