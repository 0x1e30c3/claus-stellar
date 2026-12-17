import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { sendEscrowStep } from "@/server/modules/stellar/escrow.service";
import { clientKey, payError, stellarFailure, stellarOff } from "../../shared";

// Sends the buyer's signed escrow step — only if it hashes to the
// transaction this order is waiting for — then reads the escrow back.
export const dynamic = "force-dynamic";

const body = z
  .object({
    escrowId: z.string().min(4).max(64),
    signedXdr: z.string().min(40).max(40_000),
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!(await rateLimit(`stellar:escrow:${clientKey(request)}`, 20, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { escrowId, signedXdr }.");
  try {
    return Response.json(
      await sendEscrowStep(parsed.data.escrowId, parsed.data.signedXdr, {
        signer: "buyer",
      }),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
