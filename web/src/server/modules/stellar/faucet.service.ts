import "server-only";
import { minOut } from "../../../features/markets/swap";
import { txUrl } from "../../../features/stellar/explorer";
import {
  FAUCET_SEND_UNITS,
  FAUCET_SLIPPAGE_BPS,
  readFaucetTrade,
} from "../../../features/stellar/faucet";
import {
  config,
  decodePathPayment,
  dexQuote,
  friendbot,
  pathPaymentDelivered,
  preparePathPayment,
  submit,
  walletHoldings,
} from "./rpc";
import {
  ChainMismatchError,
  PayerNotReadyError,
  StellarOffError,
} from "./stellar.errors";

// Test funds for the testnet demo: see features/stellar/faucet.ts for why
// this is Friendbot plus one trade the payer's own wallet signs. Nothing is
// recorded anywhere: it is the payer's wallet, not anyone's Claus balance.

function testnet() {
  const c = config();
  if (c.network !== "testnet")
    throw new StellarOffError("Test funds exist on testnet only.");
  return { c, usdc: `USDC:${c.usdcIssuer}` };
}

export type FaucetOffer = {
  xdr: string;
  /** Whether Friendbot created the account just now. */
  created: boolean;
  sendUnits: string;
  receiveUnits: string;
  minUnits: string;
};

/** Creates the account if it has to, then builds the trade for the wallet to sign. */
export async function prepareTestFunds(address: string): Promise<FaucetOffer> {
  const { usdc } = testnet();
  let h = await walletHoldings(address, usdc);
  let created = false;
  if (!h.exists) {
    await friendbot(address);
    created = true;
    h = await walletHoldings(address, usdc);
    if (!h.exists)
      throw new PayerNotReadyError(
        "Friendbot has not created that account yet. Try again in a few seconds.",
      );
  }
  // 1 000 lumens out, and enough left for the reserve and the trustline.
  if (h.xlmUnits < FAUCET_SEND_UNITS + 20n * 10_000_000n)
    throw new PayerNotReadyError(
      "That wallet has fewer than 1 020 test lumens. Fund it at https://friendbot.stellar.org, or use a new testnet account.",
    );
  const q = await dexQuote("native", FAUCET_SEND_UNITS, usdc);
  if (!q || q.units === 0n)
    throw new PayerNotReadyError(
      "The testnet order book has no USDC to trade right now. Get some at https://faucet.circle.com (choose Stellar).",
    );
  const min = minOut(q.units, FAUCET_SLIPPAGE_BPS);
  return {
    xdr: await preparePathPayment({
      source: address,
      send: "native",
      sendUnits: FAUCET_SEND_UNITS,
      receive: usdc,
      minUnits: min,
      path: q.path,
      addTrustline: !h.trustline,
    }),
    created,
    sendUnits: FAUCET_SEND_UNITS.toString(),
    receiveUnits: q.units.toString(),
    minUnits: min.toString(),
  };
}

/** Sends the signed trade, only if it is the one the faucet builds. */
export async function completeTestFunds(
  address: string,
  signedXdr: string,
): Promise<{ hash: string; url: string; receivedUnits: string }> {
  const { c, usdc } = testnet();
  const read = readFaucetTrade(decodePathPayment(signedXdr), {
    address,
    usdc,
  });
  if (!read.ok) throw new ChainMismatchError(read.reason);
  const hash = await submit(signedXdr);
  const received = await pathPaymentDelivered(hash);
  return {
    hash,
    url: txUrl(c.network, hash),
    receivedUnits: received.toString(),
  };
}
