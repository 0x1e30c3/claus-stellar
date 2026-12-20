import {
  ApiNotFound,
  api,
  idOf,
  invoiceApi,
} from "@/server/modules/developer/api";
import { getCheckout } from "@/server/modules/developer/checkouts";
import { voidInvoice } from "@/server/modules/invoices/invoices.service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST /api/v1/invoices/:id/void: close an unpaid invoice. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return api(request, async ({ owner, origin, idempotent }) => {
    return idempotent({ id }, async (tx) => {
      const found = await getCheckout(owner, idOf(id), tx);
      if (found?.source !== "dashboard")
        throw new ApiNotFound("No such invoice.");
      return invoiceApi(await voidInvoice(owner, found.id, tx), origin);
    });
  });
}
