import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { toMinor } from "../../../features/invoices/money";
import { FX_CURRENCIES } from "../../../features/stellar/fx";
import { ChainRuleError } from "../../../features/stellar/rules";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "../../trpc";
import { InvoiceNumberTakenError } from "../invoices/invoices.errors";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "../payments/payments.errors";
import { requireUsername } from "../profiles/profiles.service";
import {
  escrowForInvoice,
  ownerEscrows,
  prepareDelivered,
  sendEscrowStep,
} from "./escrow.service";
import {
  createLocalPricedInvoice,
  fxRate,
  LocalPriceError,
  localInvoiceInput,
} from "./fx.service";
import { offRampQuote, offRamps, simulateOffRamp } from "./gaian.service";
import { marketDetail, marketWatch } from "./markets.service";
import {
  completeFaucet,
  completeGrow,
  growView,
  prepareFaucet,
  prepareGrow,
  savingsOverview,
} from "./savings/savings.service";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
  StellarOffError,
  TxFailedError,
  TxPendingError,
} from "./stellar.errors";
import {
  completeActivation,
  completeDeposit,
  completePayout,
  completeRefund,
  completeSend,
  completeVault,
  completeWithdraw,
  prepareActivation,
  prepareDeposit,
  preparePayout,
  prepareRefund,
  prepareSend,
  prepareVault,
  prepareWithdraw,
  railFor,
  refundableStellarPayments,
  stellarBalances,
  stellarStatus,
  syncSoon,
} from "./stellar.service";
import {
  completeSwap,
  prepareSwap,
  swapQuote,
  swapWallet,
} from "./swap.service";

// The dashboard's half of the Stellar rail. Every write is two calls: the
// server prepares an unsigned transaction, the owner's wallet signs it, and
// the second call sends it and reads the result back. Nothing is signed here.

const owner = (ctx: { privyUserId: string }) =>
  requireUsername(ctx.privyUserId);

const address = z
  .string()
  .regex(/^G[A-Z2-7]{55}$/, "Connect a Stellar wallet first.");
const signed = z.object({ signedXdr: z.string().min(40).max(20_000) });
const swapInput = z.object({
  side: z.enum(["buy", "sell"]),
  // Checked again, as units of 7 decimals, by the service.
  amount: z.string().trim().min(1).max(24),
});
const amount = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 25.00.");
const target = z
  .string()
  .regex(
    /^(tax_reserve|merchant_payable|pos:[a-z0-9][a-z0-9-]{0,40})$/,
    "Choose tax, a pot, or what is yours.",
  );

/** Every domain error keeps its sentence; anything else stays a 500. */
async function speak<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (
      e instanceof ChainRuleError ||
      e instanceof LocalPriceError ||
      e instanceof InvoiceNotPayableError ||
      e instanceof PayerNotReadyError ||
      e instanceof ChainMismatchError ||
      e instanceof TxFailedError
    )
      throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
    if (e instanceof NotActivatedError || e instanceof StellarOffError)
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: e.message });
    if (e instanceof InvoiceNumberTakenError)
      throw new TRPCError({ code: "CONFLICT", message: e.message });
    if (e instanceof PaymentNotFoundError)
      throw new TRPCError({ code: "NOT_FOUND", message: e.message });
    if (e instanceof TxPendingError)
      throw new TRPCError({ code: "TIMEOUT", message: e.message });
    throw e;
  }
}

const venueId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,40}$/)
  .nullable()
  .optional();

const growPot = z
  .string()
  .regex(/^pos:[a-z0-9][a-z0-9-]{0,40}$/, "A pot, as pos:<name>.")
  .nullable()
  .optional();

export const stellarRouter = createTRPCRouter({
  /** Whether a username takes USDC. Public: the pay pages ask it. */
  rail: publicProcedure
    .input(z.object({ username: z.string().min(1).max(40) }))
    .query(({ input }) => railFor(input.username)),

  status: protectedProcedure.query(async ({ ctx }) =>
    stellarStatus(await owner(ctx)),
  ),

  prepareActivation: protectedProcedure
    .input(z.object({ address }))
    .mutation(async ({ ctx, input }) =>
      speak(async () => prepareActivation(await owner(ctx), input.address)),
    ),

  completeActivation: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeActivation(await owner(ctx), input.signedXdr)),
    ),

  balances: protectedProcedure.query(async ({ ctx }) =>
    speak(async () => {
      const me = await owner(ctx);
      await syncSoon();
      return stellarBalances(me);
    }),
  ),

  /** A top-up into one of the owner's balances, from whichever wallet is connected. */
  prepareDeposit: protectedProcedure
    .input(z.object({ target, amount, from: address }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareDeposit(await owner(ctx), {
          target: input.target,
          amountMinor: toMinor(input.amount),
          from: input.from,
        }),
      ),
    ),

  completeDeposit: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeDeposit(await owner(ctx), input.signedXdr)),
    ),

  /** Part of a balance to another account, by @username, inside the contract. */
  prepareSend: protectedProcedure
    .input(z.object({ username: z.string().min(1).max(64), target, amount }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareSend(await owner(ctx), {
          username: input.username,
          target: input.target,
          amountMinor: toMinor(input.amount),
        }),
      ),
    ),

  completeSend: protectedProcedure
    .input(signed.extend({ username: z.string().min(1).max(64) }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        completeSend(await owner(ctx), input.username, input.signedXdr),
      ),
    ),

  prepareWithdraw: protectedProcedure
    .input(z.object({ target, amount, to: address.optional() }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareWithdraw(await owner(ctx), {
          target: input.target,
          amountMinor: toMinor(input.amount),
          to: input.to,
        }),
      ),
    ),

  completeWithdraw: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeWithdraw(await owner(ctx), input.signedXdr)),
    ),

  /** A release waiting for the owner's signature: its withdrawal, unsigned. */
  preparePayout: protectedProcedure
    .input(z.object({ payoutId: z.string().min(4).max(64) }))
    .mutation(async ({ ctx, input }) =>
      speak(async () => preparePayout(await owner(ctx), input.payoutId)),
    ),

  completePayout: protectedProcedure
    .input(signed.extend({ payoutId: z.string().min(4).max(64) }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        completePayout(await owner(ctx), input.payoutId, input.signedXdr),
      ),
    ),

  prepareVault: protectedProcedure
    .input(
      z.object({
        pot: z.string().regex(/^pos:[a-z0-9][a-z0-9-]{0,40}$/, "Choose a pot."),
        /** YYYY-MM-DD, or null for no date. */
        lockUntil: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
        goal: amount.nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareVault(await owner(ctx), {
          pot: input.pot,
          lockUntil: input.lockUntil
            ? new Date(`${input.lockUntil}T00:00:00Z`)
            : null,
          goalMinor: input.goal ? toMinor(input.goal) : null,
        }),
      ),
    ),

  completeVault: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeVault(await owner(ctx), input.signedXdr)),
    ),

  /** Every savings venue side by side: worth in each, rate, open or not. */
  savings: protectedProcedure.query(async ({ ctx }) =>
    speak(async () => savingsOverview(await owner(ctx))),
  ),

  /** One venue in full: worth now, put in, earned, rate, by pot. */
  grow: protectedProcedure
    .input(z.object({ venue: venueId }).optional())
    .query(async ({ ctx, input }) =>
      speak(async () => growView(await owner(ctx), input?.venue)),
    ),

  /** Supply to the pool, or take back (`amount: null` takes back all of it). */
  prepareGrow: protectedProcedure
    .input(
      z.object({
        venue: venueId,
        kind: z.enum(["supply", "withdraw"]),
        amount: amount.nullable(),
        /** `pos:<slug>`: set a supply aside for a pot, or take from its share. */
        pot: growPot,
        /** The owner's statement that they may hold a restricted venue's asset. */
        eligible: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareGrow(await owner(ctx), {
          venue: input.venue,
          kind: input.kind,
          amountMinor: input.amount ? toMinor(input.amount) : null,
          pot: input.pot,
          eligible: input.eligible,
        }),
      ),
    ),

  /** Testnet: Blend's faucet transaction for the owner's wallet to sign. */
  prepareFaucet: protectedProcedure.mutation(async ({ ctx }) =>
    speak(async () => prepareFaucet(await owner(ctx))),
  ),

  completeFaucet: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeFaucet(await owner(ctx), input.signedXdr)),
    ),

  completeGrow: protectedProcedure
    .input(signed.extend({ venue: venueId, pot: growPot }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        completeGrow(await owner(ctx), input.signedXdr, {
          venue: input.venue,
          pot: input.pot,
        }),
      ),
    ),

  refundable: protectedProcedure.query(async ({ ctx }) =>
    refundableStellarPayments(await owner(ctx)),
  ),

  prepareRefund: protectedProcedure
    .input(z.object({ paymentId: z.string().min(4).max(64), amount }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        prepareRefund(await owner(ctx), {
          paymentId: input.paymentId,
          amountMinor: toMinor(input.amount),
        }),
      ),
    ),

  /** Market watch: Reflector's currencies and the order book's assets. */
  markets: protectedProcedure.query(() => marketWatch()),
  market: protectedProcedure
    .input(
      z.object({
        source: z.enum(["fx", "crypto", "dex"]),
        // A symbol, nothing else: it becomes a Soroban symbol or a lookup key.
        code: z.string().regex(/^[A-Z0-9]{1,12}$/),
      }),
    )
    .query(({ input }) => marketDetail(input)),

  /** What the owner's wallet holds for a swap, and what may be spent. */
  swapWallet: protectedProcedure.query(async ({ ctx }) =>
    speak(async () => swapWallet(await owner(ctx))),
  ),

  /** What the order book would give right now for this much. */
  swapQuote: protectedProcedure
    .input(swapInput)
    .query(async ({ ctx, input }) =>
      speak(async () => swapQuote(await owner(ctx), input)),
    ),

  /** USDC for XLM or back, from the owner's wallet to itself, unsigned. */
  prepareSwap: protectedProcedure
    .input(swapInput.extend({ slippageBps: z.number().int() }))
    .mutation(async ({ ctx, input }) =>
      speak(async () => prepareSwap(await owner(ctx), input)),
    ),

  completeSwap: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeSwap(await owner(ctx), input.signedXdr)),
    ),

  /** Reflector's current price for one unit of a local currency, in USD. */
  fxRate: protectedProcedure
    .input(z.object({ currency: z.enum(FX_CURRENCIES) }))
    .query(({ input }) => speak(() => fxRate(input.currency))),

  /** An invoice typed in a local currency, stored in USD at one quote. */
  createLocalInvoice: protectedProcedure
    .input(localInvoiceInput)
    .mutation(async ({ ctx, input }) =>
      speak(async () => createLocalPricedInvoice(await owner(ctx), input)),
    ),

  /** The escrow behind an invoice, for its public page. The token is the capability. */
  escrow: publicProcedure
    .input(z.object({ token: z.string().min(8).max(128) }))
    .query(({ input }) => escrowForInvoice(input.token)),

  escrows: protectedProcedure.query(async ({ ctx }) =>
    ownerEscrows(await owner(ctx)),
  ),

  /** The merchant says the order went out: the escrow's milestone becomes Completed. */
  prepareDelivered: protectedProcedure
    .input(z.object({ escrowId: z.string().min(4).max(64) }))
    .mutation(async ({ ctx, input }) =>
      speak(async () => prepareDelivered(await owner(ctx), input.escrowId)),
    ),

  completeDelivered: protectedProcedure
    .input(signed.extend({ escrowId: z.string().min(4).max(64) }))
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        sendEscrowStep(input.escrowId, input.signedXdr, {
          signer: "merchant",
          owner: await owner(ctx),
        }),
      ),
    ),

  /** Withdraw to a bank through Gaian — simulated, and labelled so. */
  offRampQuote: protectedProcedure
    .input(z.object({ amount, currency: z.enum(["USD", ...FX_CURRENCIES]) }))
    .mutation(({ input }) =>
      speak(() =>
        offRampQuote({
          amountMinor: toMinor(input.amount),
          currency: input.currency,
        }),
      ),
    ),

  offRamp: protectedProcedure
    .input(
      z.object({
        target,
        amount,
        currency: z.enum(["USD", ...FX_CURRENCIES]),
        bank: z.string().trim().min(2, "Name the bank account.").max(80),
      }),
    )
    .mutation(async ({ ctx, input }) =>
      speak(async () =>
        simulateOffRamp(await owner(ctx), {
          target: input.target,
          amountMinor: toMinor(input.amount),
          currency: input.currency,
          bank: input.bank,
        }),
      ),
    ),

  offRamps: protectedProcedure.query(async ({ ctx }) =>
    offRamps(await owner(ctx)),
  ),

  completeRefund: protectedProcedure
    .input(signed)
    .mutation(async ({ ctx, input }) =>
      speak(async () => completeRefund(await owner(ctx), input.signedXdr)),
    ),
});
