import { z } from "zod";
import {
  ApiNotFound,
  api,
  idOf,
  linkApi,
} from "@/server/modules/developer/api";
import { amountInput } from "@/server/modules/paymentLinks/paymentLinks.schema";
import {
  listMyLinks,
  setLinkArchived,
  updateLink,
} from "@/server/modules/paymentLinks/paymentLinks.service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function mine(owner: string, id: string) {
  const link = (await listMyLinks(owner)).find((l) => l.id === idOf(id));
  if (!link) throw new ApiNotFound("No such payment link.");
  return link;
}

/** GET /api/v1/payment_links/:id */
export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return api(request, async ({ owner, origin }) =>
    linkApi(await mine(owner, id), origin),
  );
}

const update = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    amount: z.string().nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();

/** POST /api/v1/payment_links/:id: change the title, description, amount, or switch it off and on. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return api(request, async ({ owner, origin, body, idempotent }) => {
    const change = update.parse(body ?? {});
    return idempotent({ id, ...change }, async () => {
      const link = await mine(owner, id);
      let out = link;
      if (
        change.title !== undefined ||
        change.description !== undefined ||
        change.amount !== undefined
      )
        out = await updateLink(owner, {
          id: link.id,
          title: change.title ?? link.title,
          description:
            change.description === undefined
              ? link.description
              : change.description || null,
          amount:
            change.amount === undefined
              ? link.amountMinor
              : amountInput.parse(change.amount),
        });
      if (change.active !== undefined)
        out = await setLinkArchived(owner, {
          id: link.id,
          archived: !change.active,
        });
      return linkApi(out, origin);
    });
  });
}
