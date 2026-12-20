import { checkoutFor, getCheckout } from "@/server/modules/developer/checkouts";
import {
  apiError,
  apiJson,
  authorize,
  publicOrigin,
  requestIdOf,
  withRequestId,
} from "@/server/modules/developer/http";

export const dynamic = "force-dynamic";

/** GET /api/v1/checkouts/:id: current status of one of the account's checkouts. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const rid = requestIdOf(request);
  const auth = await authorize(request);
  if (auth instanceof Response) return withRequestId(auth, rid);
  const { id } = await params;
  if (!/^[0-9A-Za-z]{8,24}$/.test(id))
    return withRequestId(apiError(404, "not_found", "No such checkout."), rid);
  const invoice = await getCheckout(auth.owner, id);
  if (!invoice)
    return withRequestId(apiError(404, "not_found", "No such checkout."), rid);
  return withRequestId(
    apiJson(await checkoutFor(invoice, publicOrigin(request))),
    rid,
  );
}
