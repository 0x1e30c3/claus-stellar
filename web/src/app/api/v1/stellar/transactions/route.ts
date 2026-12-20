import { z } from "zod";
import { toMinor } from "@/features/invoices/money";
import { api } from "@/server/modules/developer/api";
import { config } from "@/server/modules/stellar/rpc";
import {
  prepareDeposit,
  prepareSend,
  prepareWithdraw,
} from "@/server/modules/stellar/stellar.service";

export const dynamic = "force-dynamic";

// Money that moves is signed by the wallet it moves from, never by Claus and
// never by an API key. This route only *builds* the transaction: it returns
// unsigned XDR with the signer's own address as the source, for the owner's
// wallet (or, for a deposit, whichever wallet pays) to sign. Send the signed
// XDR to /api/v1/stellar/transactions/submit.

const G = z.string().regex(/^G[A-Z2-7]{55}$/, "A Stellar G-address.");
const amount = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "A USDC amount, e.g. 25.00.");
const target = z
  .string()
  .regex(
    /^(merchant_payable|tax_reserve|pos:[a-z0-9][a-z0-9-]{0,40})$/,
    "merchant_payable, tax_reserve or pos:<name>.",
  );

const prepare = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deposit"), target, amount, from: G }).strict(),
  z
    .object({
      action: z.literal("send"),
      target,
      amount,
      to: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      action: z.literal("withdraw"),
      target,
      amount,
      to: G.optional(),
    })
    .strict(),
]);

const label = (target: string) =>
  target === "merchant_payable"
    ? "your balance"
    : target === "tax_reserve"
      ? "your tax reserve"
      : `your "${target.slice(4)}" pot`;

/** The move in one sentence, from the same values the transaction was built from. */
function summary(p: z.infer<typeof prepare>): string {
  if (p.action === "deposit")
    return `Deposit ${p.amount} USDC from ${p.from} into ${label(p.target)}.`;
  if (p.action === "send")
    return `Send ${p.amount} USDC from ${label(p.target)} to @${p.to.replace(/^@/, "")}.`;
  return `Withdraw ${p.amount} USDC from ${label(p.target)} to ${p.to ?? "your own wallet"}.`;
}

/** POST /api/v1/stellar/transactions: an unsigned deposit, send or withdrawal. */
export async function POST(request: Request) {
  return api(
    request,
    async ({ owner, body, note, idempotent }) => {
      const p = prepare.parse(body);
      return idempotent(p, async () => {
        const amountMinor = toMinor(p.amount);
        let xdr: string;
        let signer: string | null = null;
        if (p.action === "deposit") {
          ({ xdr } = await prepareDeposit(owner, {
            target: p.target,
            amountMinor,
            from: p.from,
          }));
          signer = p.from;
        } else if (p.action === "send") {
          ({ xdr } = await prepareSend(owner, {
            username: p.to,
            target: p.target,
            amountMinor,
          }));
        } else {
          // Only to where this owner has already sent money with their own
          // hands: a key, or an agent holding one, cannot introduce a new
          // payee, however convincing the request that reached it.
          ({ xdr } = await prepareWithdraw(
            owner,
            { target: p.target, amountMinor, to: p.to },
            { knownOnly: true },
          ));
        }
        const c = config();
        const counterparty = p.action === "deposit" ? p.from : p.to;
        note({
          action: p.action,
          target: p.target,
          amount: p.amount,
          counterparty: counterparty ?? "own wallet",
        });
        return {
          object: "stellar_transaction",
          action: p.action,
          status: "unsigned",
          network: c.network,
          network_passphrase: c.passphrase,
          /** Who must sign: the paying wallet for a deposit, the owner's rail address otherwise. */
          signer,
          /** What signing this does, in words, to show the person before they sign. */
          summary: summary(p),
          xdr,
        };
      });
    },
    201,
  );
}
