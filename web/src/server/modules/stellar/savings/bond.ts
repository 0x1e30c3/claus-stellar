import "server-only";
import { classicAsset } from "../../../../features/savings/venues";
import { sharesFor } from "../../../../features/stellar/grow";
import { InvoiceNotPayableError } from "../../payments/payments.errors";
import {
  assetStanding,
  decodePathPayment,
  dexQuote,
  issuerBondPrice,
  pathPaymentDelivered,
  preparePathPayment,
  submit,
} from "../rpc";
import { ChainMismatchError } from "../stellar.errors";
import type { Adapter, Position } from "./adapter";

// An Etherfuse Stablebond, bought and sold on the Stellar DEX with USDC.
// Classic operations, not a contract: a path payment from the owner to the
// owner (strict send), with a trustline for the bond added first when the
// wallet has none. The issuer's flags (Horizon, 2026-12-11): no auth
// required, revocable, clawback enabled, so any wallet may hold it and
// Etherfuse may freeze or take it back. The screen says so before anyone
// signs.
//
// What a holding is worth is what the market would pay for all of it now
// (a strict-send quote back to USDC), because that is what selling would
// actually return; on mainnet the issuer's own price is shown beside it.
// Every trade carries a floor of 99% of the quote it was built from.

const SLIPPAGE_BPS = 100n;
const ONE = 10_000_000n; // one token, in base units
const floor = (units: bigint) => (units * (10_000n - SLIPPAGE_BPS)) / 10_000n;

export const bond: Adapter = {
  async position(venue, address): Promise<Position> {
    const [held, cash] = await Promise.all([
      assetStanding(address, venue.contract),
      assetStanding(address, venue.asset),
    ]);
    const [full, perToken, issuer] = await Promise.all([
      held.units > 0n
        ? dexQuote(venue.contract, held.units, venue.asset)
        : null,
      dexQuote(venue.contract, ONE, venue.asset),
      issuerBondPrice(classicAsset(venue.contract).code),
    ]);
    const marketForAll = full?.units ?? 0n;
    const worth = (s: bigint) =>
      held.units > 0n
        ? (s * marketForAll) / held.units
        : perToken
          ? (s * perToken.units) / ONE
          : 0n;
    const issuerValueUnits =
      issuer && issuer.currency === "USD"
        ? (held.units * issuer.priceE7) / ONE
        : null;
    const notes: string[] = [];
    if (held.trustline && !held.authorized)
      notes.push(
        "Etherfuse has frozen this token in your wallet. It cannot be sold until they lift it.",
      );
    if (
      issuerValueUnits !== null &&
      held.units > 0n &&
      marketForAll * 100n < issuerValueUnits * 98n
    )
      notes.push(
        "Selling all of it on the DEX now would return more than 2% less than the issuer's own price: the market is thin. Selling less, or waiting, may get closer.",
      );
    const buyable = (await dexQuote(venue.asset, ONE, venue.contract)) !== null;
    return {
      shares: held.units,
      worth,
      walletUnits: cash.units,
      aprBps: null,
      utilizationBps: null,
      cashUnits: null,
      priceE12:
        issuer && issuer.currency === "USD"
          ? issuer.priceE7 * 100_000n
          : perToken
            ? perToken.units * 100_000n
            : null,
      supplyOpen: buyable,
      supplyReason: buyable
        ? null
        : "There is no market for it on the Stellar DEX right now.",
      notes,
      issuerValueUnits,
    };
  },

  async prepareSupply(venue, address, units) {
    const [quote, held] = await Promise.all([
      dexQuote(venue.asset, units, venue.contract),
      assetStanding(address, venue.contract),
    ]);
    if (!quote || quote.units === 0n)
      throw new InvoiceNotPayableError(
        "There is no market for it on the Stellar DEX right now.",
      );
    return preparePathPayment({
      source: address,
      send: venue.asset,
      sendUnits: units,
      receive: venue.contract,
      minUnits: floor(quote.units),
      path: quote.path,
      addTrustline: !held.trustline,
    });
  },

  async prepareWithdraw(venue, address, plan, position) {
    const shares =
      plan.units === null
        ? plan.maxShares
        : sharesFor(
            plan.units,
            position.shares,
            position.worth(position.shares),
          );
    if (shares <= 0n)
      throw new InvoiceNotPayableError("There is nothing to sell.");
    if (shares > plan.maxShares)
      throw new InvoiceNotPayableError("That is more than you may sell here.");
    const quote = await dexQuote(venue.contract, shares, venue.asset);
    if (!quote || quote.units === 0n)
      throw new InvoiceNotPayableError(
        "There is no buyer for it on the Stellar DEX right now.",
      );
    return preparePathPayment({
      source: address,
      send: venue.contract,
      sendUnits: shares,
      receive: venue.asset,
      minUnits: floor(quote.units),
      path: quote.path,
      addTrustline: false,
    });
  },

  asked(venue, address, signedXdr) {
    const pay = decodePathPayment(signedXdr);
    const mine = pay.source === address && pay.destination === address;
    if (
      mine &&
      pay.send === venue.asset &&
      pay.receive === venue.contract &&
      pay.trustlines.every((t) => t === venue.contract)
    )
      return { kind: "supply", units: pay.sendUnits };
    if (
      mine &&
      pay.send === venue.contract &&
      pay.receive === venue.asset &&
      pay.trustlines.length === 0
    )
      return { kind: "withdraw", shares: pay.sendUnits };
    throw new ChainMismatchError(
      "That is not the trade you were given. Start again.",
    );
  },

  async complete(venue, address, signedXdr) {
    const asked = bond.asked(venue, address, signedXdr);
    const pay = decodePathPayment(signedXdr);
    const hash = await submit(signedXdr);
    const delivered = await pathPaymentDelivered(hash);
    return {
      hash,
      moved:
        asked.kind === "supply"
          ? { kind: "supply", units: pay.sendUnits, shares: delivered }
          : { kind: "withdraw", units: delivered, shares: pay.sendUnits },
    };
  },
};
