import "server-only";
import type { Allocation } from "../../../features/split/evaluate";
import { account } from "./accounts";
import { type Posting, post } from "./ledger.service";
import { accountFor, planSplit } from "./split.service";

// Settlement: money that was taken sits in `in_flight` until the owner's
// rules say where it belongs. One posting moves all of it at once, so the
// account is either entirely settled or untouched.

export type Settlement = {
  settled: boolean;
  allocations: Allocation[];
};

/**
 * Divides one capture according to the owner's rules. The transaction id is
 * derived from the capture, so settling twice is a no-op — and because the
 * whole of `in_flight` for this capture is moved in a single posting, a
 * partial settlement cannot exist.
 */
export async function settleCapture(input: {
  owner: string;
  captureId: string;
  invoiceId: string;
  grossMinor: bigint;
  currency: string;
  /**
   * The split as it already happened elsewhere — on the Stellar rail the
   * contract divides the payment on arrival, and the books follow what the
   * chain did rather than what today's rules would do. When given, the
   * owner's rules are not consulted at all.
   */
  allocations?: Allocation[];
}): Promise<Settlement> {
  const allocations =
    input.allocations ?? (await planSplit(input.owner, input.grossMinor));
  if (allocations.length === 0) return { settled: false, allocations };
  const total = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  if (total !== input.grossMinor)
    throw new Error(
      `A settlement of ${input.grossMinor} would post ${total}; refusing to post it.`,
    );

  const postings: Posting[] = [
    { account: account.inFlight(input.owner), debitMinor: input.grossMinor },
    ...allocations.map((allocation) => ({
      account: accountFor(input.owner, allocation.target),
      creditMinor: allocation.amountMinor,
    })),
  ];

  const { posted } = await post(
    {
      id: `settle:${input.captureId}`,
      kind: "settlement",
      owner: input.owner,
      ref: `invoice:${input.invoiceId}`,
      memo: allocations.map((a) => a.name).join(" · "),
      currency: input.currency,
    },
    postings,
  );
  return { settled: posted, allocations };
}
