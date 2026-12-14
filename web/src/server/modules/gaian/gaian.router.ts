import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { cashOutRates } from "./gaian.service";

export const gaianRouter = createTRPCRouter({
  /** Indicative rates; a failed source is said in the answer, not thrown. */
  rates: protectedProcedure.query(() => cashOutRates()),
});
