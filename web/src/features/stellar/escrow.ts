// What a Trustless Work escrow for a shop order must be, checked against
// what their API reads back before anything is recorded. Pure.
import { toMinor } from "../invoices/money";

export type EscrowExpect = {
  invoiceId: string;
  amountMinor: bigint;
  buyer: string;
  merchant: string;
  platform: string;
};

export type EscrowReadback = {
  engagementId: string;
  amount: number;
  roles: Record<string, string | undefined>;
};

/**
 * The roles a shop order uses. The buyer approves and releases (they say
 * when it arrived), the merchant provides and receives, and the platform
 * resolves a dispute — which is the one power it holds.
 */
export const escrowRoles = (
  e: Pick<EscrowExpect, "buyer" | "merchant" | "platform">,
) => ({
  approver: e.buyer,
  serviceProvider: e.merchant,
  platformAddress: e.platform,
  releaseSigner: e.buyer,
  disputeResolver: e.platform,
  receiver: e.merchant,
});

/** A sentence naming the first thing that does not match, or null. */
export function whyEscrowNotOurs(
  read: EscrowReadback,
  expect: EscrowExpect,
): string | null {
  if (read.engagementId !== expect.invoiceId)
    return "That escrow is for a different order.";
  let amount: bigint;
  try {
    amount = toMinor(String(read.amount));
  } catch {
    return "That escrow's amount is not a price.";
  }
  if (amount !== expect.amountMinor)
    return "That escrow holds a different amount.";
  const want = escrowRoles(expect);
  for (const [role, address] of Object.entries(want))
    if (read.roles[role] !== address)
      return `That escrow names a different ${role}.`;
  return null;
}
