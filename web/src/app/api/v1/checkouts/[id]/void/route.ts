import { ApiNotFound, api, idOf } from "@/server/modules/developer/api";
import { getCheckout, toCheckout } from "@/server/modules/developer/checkouts";
import { voidInvoice } from "@/server/modules/invoices/invoices.service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** POST /api/v1/checkouts/:id/void: close an unpaid checkout. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return api(request, async ({ owner, origin, idempotent }) => {
    return idempotent({ id }, async (tx) => {
      const found = await getCheckout(owner, idOf(id), tx);
      if (found?.source !== "api") throw new ApiNotFound("No such checkout.");
      return toCheckout(await voidInvoice(owner, found.id, tx), origin);
    });
  });
}
