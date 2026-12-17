import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { startEscrowOrder } from "@/server/modules/stellar/escrow.service";
import { trustlessConfigured } from "@/server/modules/stellar/trustless";
import {
  address,
  clientKey,
  payError,
  stellarFailure,
  stellarOff,
} from "../shared";

// Buying a storefront item through a Trustless Work escrow. Writes the
// invoice from the stored item, opens the escrow order and returns the
// deploy transaction for the buyer's wallet.
export const dynamic = "force-dynamic";

const body = z
  .object({
    slug: z.string().min(1).max(64),
    productId: z.string().min(1).max(64),
    amount: z.string().max(20).optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
    payer: address,
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!trustlessConfigured())
    return payError(
      503,
      "escrow_not_configured",
      "Escrow orders are not set up here.",
    );
  if (!(await rateLimit(`stellar:escrow:${clientKey(request)}`, 10, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(
      400,
      "invalid_request",
      "Send { slug, productId, payer, amount?, quantity? }.",
    );
  try {
    return Response.json(await startEscrowOrder(parsed.data));
  } catch (error) {
    return stellarFailure(error);
  }
}
