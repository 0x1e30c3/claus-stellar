import { api, limitOf, linkApi, list } from "@/server/modules/developer/api";
import { createLinkInput } from "@/server/modules/paymentLinks/paymentLinks.schema";
import {
  createLink,
  listMyLinks,
} from "@/server/modules/paymentLinks/paymentLinks.service";

export const dynamic = "force-dynamic";

/** GET /api/v1/payment_links: newest first; `?active=true|false`, `?limit=`. */
export async function GET(request: Request) {
  return api(request, async ({ owner, origin, url }) => {
    const active = url.searchParams.get("active");
    const all = (await listMyLinks(owner))
      .map((l) => linkApi(l, origin))
      .filter((l) => active === null || String(l.active) === active);
    const limit = limitOf(url);
    return list(all.slice(0, limit), all.length > limit);
  });
}

/** POST /api/v1/payment_links: `{ slug, title, description?, amount? }`; no amount lets the payer choose. */
export async function POST(request: Request) {
  return api(
    request,
    async ({ owner, origin, body }) =>
      linkApi(
        await createLink(
          owner,
          // Optional here, although the dashboard's form always sends them.
          createLinkInput.parse({
            description: null,
            amount: null,
            ...(body as object),
          }),
        ),
        origin,
      ),
    201,
  );
}
