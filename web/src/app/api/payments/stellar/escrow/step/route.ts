import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { prepareBuyerStep } from "@/server/modules/stellar/escrow.service";
import { clientKey, payError, stellarFailure, stellarOff } from "../../shared";

// The buyer's next escrow step (fund, approve, release) as an unsigned
// transaction. The transaction names the buyer as its source, so only the
// buyer's wallet can sign it, and only that exact transaction is accepted.
export const dynamic = "force-dynamic";

const body = z
  .object({
    escrowId: z.string().min(4).max(64),
    step: z.enum(["fund", "approve", "release"]),
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!(await rateLimit(`stellar:escrow:${clientKey(request)}`, 20, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { escrowId, step }.");
  try {
    return Response.json(
      await prepareBuyerStep(parsed.data.escrowId, parsed.data.step),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
