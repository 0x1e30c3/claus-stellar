import {
  ApiNotFound,
  api,
  idOf,
  invoiceApi,
} from "@/server/modules/developer/api";
import { getCheckout } from "@/server/modules/developer/checkouts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET /api/v1/invoices/:id */
export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return api(request, async ({ owner, origin }) => {
    const found = await getCheckout(owner, idOf(id));
    if (found?.source !== "dashboard")
      throw new ApiNotFound("No such invoice.");
    return invoiceApi(found, origin);
  });
}
