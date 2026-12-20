import { api } from "@/server/modules/developer/api";
import { rotateWebhookSecret } from "@/server/modules/developer/developer.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/webhook/rotate: rotate the signing secret. The new secret is
 * returned only here (the dashboard shows it once too); store it server-side.
 */
export async function POST(request: Request) {
  return api(request, async ({ owner, idempotent }) =>
    idempotent({}, async () => rotateWebhookSecret(owner)),
  );
}
