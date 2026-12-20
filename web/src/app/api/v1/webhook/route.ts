import { z } from "zod";
import { api } from "@/server/modules/developer/api";
import {
  deleteWebhook,
  getWebhook,
  setWebhook,
} from "@/server/modules/developer/developer.service";

export const dynamic = "force-dynamic";

const input = z.object({ url: z.string().trim().url().max(500) }).strict();

/** GET /api/v1/webhook: the endpoint events are signed to (secret never returned). */
export async function GET(request: Request) {
  return api(request, async ({ owner }) => {
    const hook = await getWebhook(owner);
    return { url: hook?.url ?? null };
  });
}

/** PUT /api/v1/webhook: set the endpoint. */
export async function PUT(request: Request) {
  return api(request, async ({ owner, body, idempotent }) => {
    const { url } = input.parse(body ?? {});
    return idempotent({ url }, async () => {
      await setWebhook(owner, url);
      return { url };
    });
  });
}

/** DELETE /api/v1/webhook: remove the endpoint. */
export async function DELETE(request: Request) {
  return api(request, async ({ owner, idempotent }) =>
    idempotent({}, async () => {
      await deleteWebhook(owner);
      return { deleted: true };
    }),
  );
}
