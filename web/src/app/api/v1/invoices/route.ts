import { invoiceInput } from "@/features/invoices/input";
import {
  api,
  invoiceApi,
  invoiceCreate,
  limitOf,
  list,
  offsetOf,
} from "@/server/modules/developer/api";
import {
  createInvoice,
  listInvoices,
} from "@/server/modules/invoices/invoices.service";

export const dynamic = "force-dynamic";

/** GET /api/v1/invoices: newest first; `?status=open|partially_paid|paid|void`, `?limit=`. */
export async function GET(request: Request) {
  return api(request, async ({ owner, origin, url }) => {
    const status = url.searchParams.get("status");
    const all = (await listInvoices(owner))
      .filter((i) => i.source === "dashboard")
      .map((i) => invoiceApi(i, origin))
      .filter((i) => !status || i.status === status);
    const limit = limitOf(url);
    const offset = offsetOf(url);
    return list(all.slice(offset, offset + limit), all.length > offset + limit);
  });
}

/** POST /api/v1/invoices: the same invoice the dashboard's form makes. */
export async function POST(request: Request) {
  return api(
    request,
    async ({ owner, origin, body, idempotent }) => {
      const input = invoiceInput.parse(invoiceCreate.parse(body));
      const fingerprint =
        body && typeof body === "object" && !Array.isArray(body) &&
        !("number" in body)
          ? { ...input, number: undefined }
          : input;
      return idempotent(fingerprint, async (tx) =>
        invoiceApi(await createInvoice(owner, input, tx), origin),
      );
    },
    201,
  );
}
