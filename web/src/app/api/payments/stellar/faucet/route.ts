import { z } from "zod";
import { rateLimit } from "@/server/lib/rateLimit";
import {
  completeTestFunds,
  prepareTestFunds,
} from "@/server/modules/stellar/faucet.service";
import {
  address,
  clientKey,
  payError,
  stellarFailure,
  stellarOff,
} from "../shared";

// Testnet test funds for whoever is trying the demo: `{ address }` creates
// the account with Friendbot if needed and returns a lumens→USDC trade for
// that wallet to sign; `{ address, signedXdr }` sends it, only if it is that
// trade. The server holds no key and signs nothing.
export const dynamic = "force-dynamic";

const body = z
  .object({
    address,
    signedXdr: z.string().min(40).max(20_000).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const off = stellarOff();
  if (off) return off;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return payError(400, "invalid_request", "Send { address, signedXdr? }.");
  const { signedXdr } = parsed.data;
  // Building costs a Friendbot call and an order-book read, so it is held
  // tighter than sending, and per wallet as well as per caller.
  const step = signedXdr ? "send" : "build";
  const limits = signedXdr ? 10 : 5;
  for (const key of [clientKey(request), parsed.data.address])
    if (
      !(await rateLimit(`stellar:faucet:${step}:${key}`, limits, 10 * 60_000))
        .ok
    )
      return payError(
        429,
        "rate_limited",
        "That is enough test funds for now; wait ten minutes.",
      );
  try {
    return Response.json(
      signedXdr
        ? await completeTestFunds(parsed.data.address, signedXdr)
        : await prepareTestFunds(parsed.data.address),
    );
  } catch (error) {
    return stellarFailure(error);
  }
}
