import { toMinor } from "@/features/invoices/money";
import { api, limitOf, list } from "@/server/modules/developer/api";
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
} from "@/server/modules/developer/http";
import { listInvoices } from "@/server/modules/invoices/invoices.service";

export const dynamic = "force-dynamic";

/** POST /api/v1/checkouts: create a checkout for the API key's account. */
export async function POST(request: Request) {
  const auth = await authorize(request);
  if (auth instanceof Response) return auth;
  let body: unknown;
  try {
    body = await readBody(request);
  } catch (e) {
    return e instanceof BodyTooLargeError
      ? apiError(413, "too_large", "The body is larger than 64 KiB.")
      : apiError(400, "invalid_json", "The body must be JSON.");
  }
  const parsed = checkoutInput.safeParse(body);
  if (!parsed.success)
    return apiError(
      400,
      "invalid_request",
      parsed.error.issues
        .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
        .join("; "),
    );
  const input = parsed.data;
  try {
    if (toMinor(input.amount) <= 0n) throw new Error();
  } catch {
    return apiError(
      400,
      "invalid_amount",
      "amount must be positive, with up to 2 decimals.",
    );
  }
  const invoice = await createCheckout(auth.owner, input);
  await recordCall(auth, request, 201, { id: invoice.id });
  return apiJson(await checkoutFor(invoice, publicOrigin(request)), 201);
}

/** GET /api/v1/checkouts: newest first; `?status=open|partially_paid|paid|void`, `?reference=`, `?limit=`. */
export async function GET(request: Request) {
  return api(request, async ({ owner, origin, url }) => {
    const status = url.searchParams.get("status");
    const reference = url.searchParams.get("reference");
    const limit = limitOf(url);
    const out = [];
    let more = false;
    for (const invoice of await listInvoices(owner)) {
      if (invoice.source !== "api") continue;
      if (reference && invoice.reference !== reference) continue;
      const checkout = await checkoutFor(invoice, origin);
      if (status && checkout.status !== status) continue;
      if (out.length === limit) {
        more = true;
        break;
      }
      out.push(checkout);
    }
    return list(out, more);
  });
}
