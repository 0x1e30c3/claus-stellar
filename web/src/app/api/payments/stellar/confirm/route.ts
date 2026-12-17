import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { confirmStellarPayment } from "@/server/modules/stellar/stellar.service";
import { clientKey, payError, stellarFailure, stellarOff } from "../shared";

// For a payer whose submit response was lost: given the hash, read the
// transaction back from the chain and record it if it is this payment.
// Safe to call any number of times.
export const dynamic = "force-dynamic";

const body = z
  .object({
    paymentId: z.string().min(4).max(64),
    txHash: z.string().regex(/^[0-9a-fA-F]{64}$/),
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (
    !(await rateLimit(`stellar:confirm:${clientKey(request)}`, 30, 60_000)).ok
  )
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { paymentId, txHash }.");
  try {
    return Response.json(
      await confirmStellarPayment(parsed.data.txHash, parsed.data.paymentId),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
