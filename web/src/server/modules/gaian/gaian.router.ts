import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { requireUsername } from "../profiles/profiles.service";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
  StellarOffError,
  TxFailedError,
  TxPendingError,
} from "../stellar/stellar.errors";
import { GaianError, GaianOffError } from "./gaian.errors";
import {
  completeCashOut,
  listCashOuts,
  prepareCashOut,
  quoteQr,
  readQr,
  refreshMyOrder,
} from "./gaian.orders";
import { cashOutRates, verification, verificationLink } from "./gaian.service";

const owner = (ctx: { privyUserId: string }) =>
  requireUsername(ctx.privyUserId);

/** Every refusal on this road is already a sentence; say it as one. */
async function speak<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof GaianOffError || e instanceof StellarOffError)
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: e.message });
    if (e instanceof NotActivatedError || e instanceof PayerNotReadyError)
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: e.message });
    if (
      e instanceof GaianError ||
      e instanceof ChainMismatchError ||
      e instanceof TxFailedError ||
      e instanceof TxPendingError
    )
      throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
    throw e;
  }
}

const qr = z.string().trim().min(10).max(1024);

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

  /** Who a QR pays. A mutation: the QR's text is not for a URL or a cache. */
  readQr: protectedProcedure
    .input(z.object({ qr }).strict())
    .mutation(async ({ ctx, input }) =>
      speak(async () => readQr(await owner(ctx), input.qr)),
    ),
  /** Gaian's binding price, held for two minutes. */
  quote: protectedProcedure
    .input(z.object({ qr, amount: z.string().trim().min(1).max(24) }).strict())
    .mutation(async ({ ctx, input }) =>
      speak(async () => quoteQr(await owner(ctx), input)),
    ),
  /** Places the order and returns Gaian's unsigned transaction, checked. */
  prepare: protectedProcedure
    .input(
      z
        .object({
          quoteId: z.string().min(1).max(100),
          payWith: z.enum(["USDC", "XLM"]),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) =>
      speak(async () => prepareCashOut(await owner(ctx), input)),
    ),
  /** Checks the signed copy again, sends it, and verifies with Gaian. */
  complete: protectedProcedure
    .input(
      z
        .object({
          orderId: z.string().min(1).max(100),
          signedXdr: z.string().min(1).max(20_000),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeCashOut(await owner(ctx), input)),
    ),
  orders: protectedProcedure.query(async ({ ctx }) =>
    listCashOuts(await owner(ctx)),
  ),
  refresh: protectedProcedure
    .input(z.object({ orderId: z.string().min(1).max(100) }).strict())
    .mutation(async ({ ctx, input }) =>
      speak(async () => refreshMyOrder(await owner(ctx), input.orderId)),
    ),
});
