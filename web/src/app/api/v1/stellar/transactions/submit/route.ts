import { z } from "zod";
import { api } from "@/server/modules/developer/api";
import {
  completeDeposit,
  completeSend,
  completeWithdraw,
  recoverSubmittedTransaction,
} from "@/server/modules/stellar/stellar.service";

export const dynamic = "force-dynamic";

const signedXdr = z.string().min(40).max(20_000);

const submit = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deposit"), signed_xdr: signedXdr }).strict(),
  z
    .object({
      action: z.literal("send"),
      signed_xdr: signedXdr,
      to: z.string().min(1).max(64),
    })
    .strict(),
  z.object({ action: z.literal("withdraw"), signed_xdr: signedXdr }).strict(),
]);

/**
 * POST /api/v1/stellar/transactions/submit: sends a transaction this API
 * built, once signed. It is checked to be that kind of move, for this
 * owner, before it is sent, and the books follow the contract's own event.
 */
export async function POST(request: Request) {
  return api(request, async ({ owner, body, note, idempotent }) => {
    const s = submit.parse(body);
    return idempotent(
      s,
      async () => {
        const done =
          s.action === "deposit"
            ? await completeDeposit(owner, s.signed_xdr)
            : s.action === "send"
              ? await completeSend(owner, s.to, s.signed_xdr)
              : await completeWithdraw(owner, s.signed_xdr, { knownOnly: true });
        note({ action: s.action, tx: done.hash });
        return {
          object: "stellar_transaction",
          action: s.action,
          status: "confirmed",
          hash: done.hash,
          url: done.url,
        };
      },
      {
        pending: {
          status: 202,
          body: {
            object: "stellar_transaction" as const,
            action: s.action,
            status: "pending" as const,
            hash: null,
            url: null,
          },
        },
        recover: (payload) =>
          recoverSubmittedTransaction(owner, payload as typeof s),
      },
    );
  });
}
