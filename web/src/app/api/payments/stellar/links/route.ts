import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { startStellarLinkOrder } from "@/server/modules/stellar/stellar.service";
import {
  address,
  clientKey,
  payError,
  stellarFailure,
  stellarOff,
} from "../shared";

// Paying a payment link in USDC: the same fresh invoice the PayPal route
// writes, then the Stellar payment for it.
export const dynamic = "force-dynamic";

const body = z
  .object({
    owner: z.string().min(1).max(40),
    slug: z.string().min(1).max(48),
    amount: z.string().max(20).optional(),
    payer: address,
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!rateLimit(`stellar:link:${clientKey(request)}`, 20, 60_000).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(
      400,
      "invalid_request",
      "Send { owner, slug, payer, amount? }.",
    );
  try {
    return Response.json(await startStellarLinkOrder(parsed.data));
  } catch (error) {
    return stellarFailure(error);
  }
}
