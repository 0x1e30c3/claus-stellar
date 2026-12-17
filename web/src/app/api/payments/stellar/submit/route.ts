import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { submitStellarPayment } from "@/server/modules/stellar/stellar.service";
import { clientKey, payError, stellarFailure, stellarOff } from "../shared";

// The payer's wallet signed; this sends it — only if it is exactly the
// payment that was started — then reads the result back from the chain.
export const dynamic = "force-dynamic";

const body = z
  .object({
    paymentId: z.string().min(4).max(64),
    signedXdr: z.string().min(40).max(20_000),
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!(await rateLimit(`stellar:submit:${clientKey(request)}`, 20, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { paymentId, signedXdr }.");
  try {
    return Response.json(
      await submitStellarPayment(parsed.data.paymentId, parsed.data.signedXdr),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
