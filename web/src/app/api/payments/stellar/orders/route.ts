import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import { startStellarPayment } from "@/server/modules/stellar/stellar.service";
import {
  address,
  clientKey,
  payError,
  stellarFailure,
  stellarOff,
} from "../shared";

// Opened by the payer on a public invoice page: returns the unsigned `pay`
// transaction for their wallet. No session — the invoice token is the
// capability, and the payer names only their own address.
export const dynamic = "force-dynamic";

const body = z
  .object({ token: z.string().min(8).max(128), payer: address })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  if (!(await rateLimit(`stellar:order:${clientKey(request)}`, 20, 60_000)).ok)
    return payError(429, "rate_limited", "Too many attempts; wait a minute.");
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { token, payer }.");
  try {
    return Response.json(
      await startStellarPayment(parsed.data.token, parsed.data.payer),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
