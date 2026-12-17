// Test funds for the testnet demo. Pure: the amounts and the check of a
// signed trade, so the route, the button and the tests hold the same rules.
//
// Circle's testnet USDC has no programmatic faucet (faucet.circle.com sits
// behind a captcha), but the testnet order book trades it against lumens.
// So "test funds" is two things the server can do without holding a key:
// ask Friendbot to create the account with lumens, then build one trade
// from the payer's wallet to itself — a USDC trustline if it lacks one, and
// a strict-send of a fixed amount of lumens into USDC with a floor. The
// payer's wallet signs it; the server only checks the shape and sends it.

import { readSignedTrade, type SignedTrade } from "../markets/swap";

/** Lumens traded into USDC per request: 1 000 XLM, of Friendbot's 10 000. */
export const FAUCET_SEND_UNITS = 1_000n * 10_000_000n;

/** Testnet prices jump; the floor only has to stop a fill at nothing. */
export const FAUCET_SLIPPAGE_BPS = 300;

export const FRIENDBOT_URL = "https://friendbot.stellar.org";

/**
 * Whether a signed transaction is the faucet trade we would have built for
 * `address`: lumens into USDC, wallet to itself, exactly the fixed amount,
 * with a floor. Anything else is refused before it is sent — the route is
 * public, so it must not become a way to relay an arbitrary transaction.
 */
export function readFaucetTrade(
  trade: SignedTrade,
  wallet: { address: string; usdc: string },
): { ok: true } | { ok: false; reason: string } {
  const read = readSignedTrade(trade, wallet);
  if (!read.ok) return read;
  if (read.side !== "sell")
    return { ok: false, reason: "Test funds trade lumens into USDC only." };
  if (trade.sendUnits !== FAUCET_SEND_UNITS)
    return {
      ok: false,
      reason: "That is not the amount the faucet offers. Start again.",
    };
  return { ok: true };
}
