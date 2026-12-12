import "server-only";
import { units as parseUnits } from "../../../features/markets/book";
import {
  legs,
  minOut,
  readSignedTrade,
  SLIPPAGE_CHOICES_BPS,
  type SwapSide,
  spendableXlm,
  xlmPriceE7,
} from "../../../features/markets/swap";
import { txUrl } from "../../../features/stellar/explorer";
import { newId } from "../../../lib/ids";
import { getDb } from "../../db/client";
import { auditLog } from "../../db/schema";
import { InvoiceNotPayableError } from "../payments/payments.errors";
import {
  config,
  decodePathPayment,
  dexQuote,
  pathPaymentDelivered,
  preparePathPayment,
  submit,
  walletHoldings,
} from "./rpc";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
} from "./stellar.errors";
import { activation } from "./stellar.service";

// Swap USDC and XLM on the Stellar DEX, in the owner's own wallet. The same
// road as every other write here: we build a path payment from the wallet
// to itself, the wallet signs it, and we refuse anything signed that is not
// that shape before it is sent. The floor on what comes back is part of
// what is signed, so the price cannot move against the owner by more than
// they allowed, whoever sends it.
//
// It trades the wallet, not Claus balances (those sit in the contract), so
// nothing is posted to the ledger; the act is recorded in the audit log.
// Only USDC and lumens: the Treasury bond has an eligibility statement in
// front of it, and that lives in Savings, where it cannot be stepped round.

export type SwapWallet =
  | { available: false; reason: string }
  | {
      available: true;
      network: "testnet" | "mainnet";
      address: string;
      usdc: string;
      exists: boolean;
      xlmUnits: string;
      spendableXlmUnits: string;
      usdcUnits: string;
      usdcTrustline: boolean;
      slippageChoices: readonly number[];
    };

async function ownerWallet(owner: string) {
  const row = await activation(owner);
  if (!row) throw new NotActivatedError();
  const c = config();
  return { address: row.address, usdc: `USDC:${c.usdcIssuer}`, c };
}

export async function swapWallet(owner: string): Promise<SwapWallet> {
  const row = await activation(owner);
  if (!row)
    return {
      available: false,
      reason:
        "Turn on the Stellar rail first: a swap is signed by the wallet you connect there.",
    };
  const { address, usdc, c } = await ownerWallet(owner);
  const h = await walletHoldings(address, usdc);
  return {
    available: true,
    network: c.network,
    address,
    usdc,
    exists: h.exists,
    xlmUnits: h.xlmUnits.toString(),
    spendableXlmUnits: spendableXlm({
      balance: h.xlmUnits,
      subentries: h.subentries,
      sponsoring: h.sponsoring,
      sponsored: h.sponsored,
      sellingLiabilities: h.xlmSellingLiabilities,
    }).toString(),
    usdcUnits: h.assetUnits.toString(),
    usdcTrustline: h.trustline,
    slippageChoices: SLIPPAGE_CHOICES_BPS,
  };
}

function amountOf(text: string): bigint {
  let v: bigint;
  try {
    v = parseUnits(text.trim());
  } catch {
    throw new InvoiceNotPayableError(
      "Enter an amount like 25 or 12.5, with at most 7 decimals.",
    );
  }
  if (v <= 0n) throw new InvoiceNotPayableError("Enter an amount above zero.");
  return v;
}

export type SwapQuote = {
  side: SwapSide;
  sendUnits: string;
  receiveUnits: string;
  /** Dollars per lumen, E7, at this quote. */
  priceE7: string | null;
  /** Assets the DEX routes through between the two, if any. */
  path: string[];
};

/** What the order book would give right now. A quote, not a promise. */
export async function swapQuote(
  owner: string,
  input: { side: SwapSide; amount: string },
): Promise<SwapQuote> {
  const { usdc } = await ownerWallet(owner);
  const sendUnits = amountOf(input.amount);
  const { send, receive } = legs(input.side, usdc);
  const q = await dexQuote(send, sendUnits, receive);
  if (!q || q.units === 0n)
    throw new InvoiceNotPayableError(
      "The order book cannot fill that right now. Try less.",
    );
  const price = xlmPriceE7(input.side, sendUnits, q.units);
  return {
    side: input.side,
    sendUnits: sendUnits.toString(),
    receiveUnits: q.units.toString(),
    priceE7: price === null ? null : price.toString(),
    path: q.path,
  };
}

export async function prepareSwap(
  owner: string,
  input: { side: SwapSide; amount: string; slippageBps: number },
): Promise<{ xdr: string; minUnits: string; receiveUnits: string }> {
  if (!(SLIPPAGE_CHOICES_BPS as readonly number[]).includes(input.slippageBps))
    throw new InvoiceNotPayableError("Choose 0.5%, 1% or 3%.");
  const { address, usdc } = await ownerWallet(owner);
  const sendUnits = amountOf(input.amount);
  const h = await walletHoldings(address, usdc);
  if (!h.exists)
    throw new PayerNotReadyError(
      "Your wallet's account does not exist on this network yet.",
    );
  if (input.side === "buy") {
    if (!h.trustline)
      throw new PayerNotReadyError(
        "Your wallet cannot hold USDC yet. Add a USDC trustline first.",
      );
    if (h.assetUnits < sendUnits)
      throw new PayerNotReadyError("Your wallet does not hold that much USDC.");
  } else {
    const free = spendableXlm({
      balance: h.xlmUnits,
      subentries: h.subentries,
      sponsoring: h.sponsoring,
      sponsored: h.sponsored,
      sellingLiabilities: h.xlmSellingLiabilities,
    });
    if (free < sendUnits)
      throw new PayerNotReadyError(
        "That is more XLM than your wallet can spend: Stellar keeps a reserve for each thing the account holds, and a little is kept for the fee.",
      );
  }
  const { send, receive } = legs(input.side, usdc);
  const q = await dexQuote(send, sendUnits, receive);
  if (!q || q.units === 0n)
    throw new InvoiceNotPayableError(
      "The order book cannot fill that right now. Try less.",
    );
  const min = minOut(q.units, input.slippageBps);
  return {
    xdr: await preparePathPayment({
      source: address,
      send,
      sendUnits,
      receive,
      minUnits: min,
      path: q.path,
      // Lumens need no trustline, and buying needs one to have held USDC.
      addTrustline: input.side === "sell" && !h.trustline,
    }),
    minUnits: min.toString(),
    receiveUnits: q.units.toString(),
  };
}

export async function completeSwap(owner: string, signedXdr: string) {
  const { address, usdc, c } = await ownerWallet(owner);
  const trade = decodePathPayment(signedXdr);
  const read = readSignedTrade(trade, { address, usdc });
  if (!read.ok) throw new ChainMismatchError(read.reason);
  const hash = await submit(signedXdr);
  const received = await pathPaymentDelivered(hash);
  // The act, not the person: no address book, no amounts beyond the trade.
  await getDb()
    .insert(auditLog)
    .values({
      id: newId(),
      owner,
      proposalId: null,
      action: "stellar.swap",
      actor: "owner",
      detail: {
        side: read.side,
        sentUnits: trade.sendUnits.toString(),
        receivedUnits: received.toString(),
        hash,
      },
    });
  return {
    hash,
    url: txUrl(c.network, hash),
    side: read.side,
    sentUnits: trade.sendUnits.toString(),
    receivedUnits: received.toString(),
  };
}
