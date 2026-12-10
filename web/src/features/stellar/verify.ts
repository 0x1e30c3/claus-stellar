// Whether a paid event is the payment we asked for. Pure, so every refusal
// is a sentence a test can hold — and so the order of the checks is the one
// written here, not whatever a service happened to do first.

import type { PaidEvent } from "./events";
import { centsToUnits } from "./units";

export type ExpectedPayment = {
  paymentId: string;
  provider: string;
  /** Cents asked for on the payments row. */
  amountMinor: bigint;
  /** The merchant's activated Stellar address. */
  merchantAddress: string | null;
};

/** Null when the event is exactly the payment; otherwise why it is not. */
export function whyNotOurs(
  event: PaidEvent,
  expected: ExpectedPayment,
  contractId: string,
  eventContractId: string,
): string | null {
  if (eventContractId !== contractId)
    return "That transaction did not come from the Claus contract.";
  if (expected.provider !== "stellar")
    return "That payment was not started on the Stellar rail.";
  if (event.paymentId !== expected.paymentId)
    return "That transaction paid a different payment.";
  if (!expected.merchantAddress)
    return "This merchant has not turned the Stellar rail on.";
  if (event.merchant !== expected.merchantAddress)
    return "That transaction paid a different merchant.";
  if (event.units !== centsToUnits(expected.amountMinor))
    return "That transaction paid a different amount than was asked for.";
  return null;
}
