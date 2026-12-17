import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { startStellarStorefrontOrder } from "@/server/modules/stellar/stellar.service";
import {
  address,
  clientKey,
  payError,
  stellarFailure,
  stellarOff,
} from "../shared";

// Buying one storefront item in USDC. The browser sends which item and how
// many; the price is read from the stored item, never from the request.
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
  if (!(await rateLimit(`stellar:shop:${clientKey(request)}`, 20, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(
      400,
      "invalid_request",
      "Send { slug, productId, payer, amount?, quantity? }.",
    );
  try {
    return Response.json(await startStellarStorefrontOrder(parsed.data));
  } catch (error) {
    return stellarFailure(error);
  }
}
