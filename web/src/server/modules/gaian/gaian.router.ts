import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { requireUsername } from "../profiles/profiles.service";
import { GaianError, GaianOffError } from "./gaian.errors";
import { cashOutRates, verification, verificationLink } from "./gaian.service";

const owner = (ctx: { privyUserId: string }) =>
  requireUsername(ctx.privyUserId);

async function speak<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof GaianOffError)
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: e.message });
    if (e instanceof GaianError)
      throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
    throw e;
  }
}

export const gaianRouter = createTRPCRouter({
  /** Indicative rates; a failed source is said in the answer, not thrown. */
  rates: protectedProcedure.query(() => cashOutRates()),
  /** Where this account stands with Gaian, per market. */
  verification: protectedProcedure.query(async ({ ctx }) =>
    verification(await owner(ctx)),
  ),
  /** A fresh link to Gaian's own verification page. */
  verify: protectedProcedure.mutation(async ({ ctx }) =>
    speak(async () => verificationLink(await owner(ctx))),
  ),
});
