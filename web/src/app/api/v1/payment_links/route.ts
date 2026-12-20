import { api, limitOf, linkApi, list, offsetOf } from "@/server/modules/developer/api";
import { createLinkInput } from "@/server/modules/paymentLinks/paymentLinks.schema";
import {
  createLink,
  listMyLinks,
} from "@/server/modules/paymentLinks/paymentLinks.service";

export const dynamic = "force-dynamic";

/** GET /api/v1/payment_links: newest first; `?active=true|false`, `?limit=`, `?offset=`. */
export async function GET(request: Request) {
  return api(request, async ({ owner, origin, url }) => {
    const active = url.searchParams.get("active");
    const all = (await listMyLinks(owner))
      .map((l) => linkApi(l, origin))
      .filter((l) => active === null || String(l.active) === active);
    const limit = limitOf(url);
    const offset = offsetOf(url);
    return list(all.slice(offset, offset + limit), all.length > offset + limit);
  });
}

/** POST /api/v1/payment_links: `{ slug, title, description?, amount? }`; no amount lets the payer choose. */
export async function POST(request: Request) {
  return api(
    request,
    async ({ owner, origin, body, idempotent }) => {
      const input = createLinkInput.parse({
        description: null,
        amount: null,
        ...(body as object),
      });
      return idempotent(input, async (tx) =>
        linkApi(await createLink(owner, input, tx), origin),
      );
    },
    201,
  );
}
