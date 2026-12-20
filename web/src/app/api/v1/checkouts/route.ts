import { toMinor } from "@/features/invoices/money";
import { api, limitOf, list, offsetOf } from "@/server/modules/developer/api";
import {
  checkoutFor,
  createCheckout,
} from "@/server/modules/developer/checkouts";
import { checkoutInput } from "@/server/modules/developer/developer.schema";
import {
  apiError,
  apiJson,
  authorize,
  BodyTooLargeError,
  publicOrigin,
  readBody,
  recordCall,
  requestIdOf,
  withRequestId,
} from "@/server/modules/developer/http";
import {
  IdempotencyMismatch,
  idempotencyKey,
  idempotent,
} from "@/server/modules/developer/idempotency";
import { listInvoices } from "@/server/modules/invoices/invoices.service";

export const dynamic = "force-dynamic";

/** POST /api/v1/checkouts: create a checkout for the API key's account. */
export async function POST(request: Request) {
  const rid = requestIdOf(request);
  const auth = await authorize(request);
  if (auth instanceof Response) return withRequestId(auth, rid);
  let body: unknown;
  try {
    body = await readBody(request);
  } catch (e) {
    return withRequestId(
      e instanceof BodyTooLargeError
        ? apiError(413, "too_large", "The body is larger than 64 KiB.")
        : apiError(400, "invalid_json", "The body must be JSON."),
      rid,
    );
  }
  const parsed = checkoutInput.safeParse(body);
  if (!parsed.success)
    return withRequestId(
      apiError(
        400,
        "invalid_request",
        parsed.error.issues
          .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
          .join("; "),
      ),
      rid,
    );
  const input = parsed.data;
  try {
    if (toMinor(input.amount) <= 0n) throw new Error();
  } catch {
    return withRequestId(
      apiError(
        400,
        "invalid_amount",
        "amount must be positive, with up to 2 decimals.",
      ),
      rid,
    );
  }
  const key = idempotencyKey(request);
  if (key instanceof Response) return withRequestId(key, rid);
  try {
    const result = key
      ? await idempotent(
          auth,
          key,
          request.method,
          new URL(request.url).pathname,
          input,
          async (tx) => {
            const invoice = await createCheckout(auth.owner, input, tx);
            return {
              status: 201,
              body: await checkoutFor(invoice, publicOrigin(request), tx),
            };
          },
        )
      : {
          status: 201,
          body: await (async () => {
            const invoice = await createCheckout(auth.owner, input);
            return checkoutFor(invoice, publicOrigin(request));
          })(),
        };
    await recordCall(auth, request, result.status, {
      id: result.body.id,
      request_id: rid,
    });
    return withRequestId(apiJson(result.body, result.status), rid);
  } catch (error) {
    if (error instanceof IdempotencyMismatch)
      return withRequestId(
        apiError(
          422,
          "idempotency_key_reused",
          "Idempotency-Key was already used with a different request.",
        ),
        rid,
      );
    throw error;
  }
}

/** GET /api/v1/checkouts: newest first; `?status=open|partially_paid|paid|void`, `?reference=`, `?limit=`, `?offset=`. */
export async function GET(request: Request) {
  return api(request, async ({ owner, origin, url }) => {
    const status = url.searchParams.get("status");
    const reference = url.searchParams.get("reference");
    const limit = limitOf(url);
    const offset = offsetOf(url);
    const all = [];
    for (const invoice of await listInvoices(owner)) {
      if (invoice.source !== "api") continue;
      if (reference && invoice.reference !== reference) continue;
      const checkout = await checkoutFor(invoice, origin);
      if (status && checkout.status !== status) continue;
      all.push(checkout);
    }
    return list(all.slice(offset, offset + limit), all.length > offset + limit);
  });
}
