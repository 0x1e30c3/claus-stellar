import { TRPCError } from "@trpc/server";
import { and, desc, eq, like } from "drizzle-orm";
import { getServerEnv } from "../../../env.server";
import { getDb } from "../../db/client";
import { auditLog } from "../../db/schema";
import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { requireUsername } from "../profiles/profiles.service";
import {
  ApiKeyNotFoundError,
  InvalidWebhookUrlError,
  WebhookNotFoundError,
} from "./developer.errors";
import { createKeyInput, keyIdInput, webhookInput } from "./developer.schema";
import {
  createApiKey,
  deleteWebhook,
  deliverEvent,
  getWebhook,
  listApiKeys,
  listDeliveries,
  revokeApiKey,
  rotateWebhookSecret,
  setWebhook,
} from "./developer.service";

function mapError(e: unknown): never {
  if (e instanceof InvalidWebhookUrlError)
    throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  if (e instanceof ApiKeyNotFoundError || e instanceof WebhookNotFoundError)
    throw new TRPCError({ code: "NOT_FOUND", message: e.message });
  throw e;
}

const owner = (ctx: { privyUserId: string }) =>
  requireUsername(ctx.privyUserId);

export const developerRouter = createTRPCRouter({
  /** Everything the Developers page shows, in one call. */
  overview: protectedProcedure.query(async ({ ctx }) => {
    const me = await owner(ctx);
    const [keys, webhook, deliveries] = await Promise.all([
      listApiKeys(me),
      getWebhook(me),
      listDeliveries(me),
    ]);
    return {
      keys,
      webhook,
      deliveries,
      apiBase: `${(getServerEnv().APP_URL || "").replace(/\/$/, "")}/api/v1`,
    };
  }),
  createKey: protectedProcedure
    .input(createKeyInput)
    .mutation(async ({ ctx, input }) =>
      createApiKey(await owner(ctx), input.name, {
        scopes: input.scopes,
        lifetimeDays: input.lifetimeDays,
      }),
    ),
  revokeKey: protectedProcedure
    .input(keyIdInput)
    .mutation(async ({ ctx, input }) =>
      revokeApiKey(await owner(ctx), input.id).catch(mapError),
    ),
  setWebhook: protectedProcedure
    .input(webhookInput)
    .mutation(async ({ ctx, input }) =>
      setWebhook(await owner(ctx), input.url).catch(mapError),
    ),
  rotateWebhookSecret: protectedProcedure.mutation(async ({ ctx }) =>
    rotateWebhookSecret(await owner(ctx)).catch(mapError),
  ),
  deleteWebhook: protectedProcedure.mutation(async ({ ctx }) =>
    deleteWebhook(await owner(ctx)),
  ),
  testWebhook: protectedProcedure.mutation(async ({ ctx }) => {
    const delivery = await deliverEvent(await owner(ctx), "test", {
      message: "Webhook test",
    });
    if (!delivery)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Set a webhook URL first.",
      });
    return delivery;
  }),
  /** Recent API-key calls from the audit log, for debugging integrations. */
  apiRequests: protectedProcedure.query(async ({ ctx }) => {
    const me = await owner(ctx);
    return getDb()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.owner, me), like(auditLog.action, "api.%")))
      .orderBy(desc(auditLog.createdAt))
      .limit(50);
  }),
});
