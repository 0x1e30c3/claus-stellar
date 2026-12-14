// What Gaian's numbers mean. Two separate vocabularies whose values overlap
// (both have a 1), so they are kept in two maps and never compared across.

export type OrderStatus = 0 | 1 | 2 | 3 | 4 | 10 | 20 | 21 | 22 | 99;

/** GET /api/v2/orders/{id} → data.status. */
const ORDER: Record<
  number,
  { label: string; terminal: boolean; sentence: string }
> = {
  0: { label: "pending", terminal: false, sentence: "Gaian has the order." },
  1: {
    label: "awaiting_deposit",
    terminal: false,
    sentence: "Waiting for your USDC to arrive.",
  },
  2: {
    label: "payment_received",
    terminal: false,
    sentence: "Gaian received your USDC.",
  },
  3: {
    label: "queued",
    terminal: false,
    sentence: "Queued for the payout.",
  },
  4: {
    label: "processing",
    terminal: false,
    sentence: "Gaian is paying the recipient.",
  },
  10: {
    label: "completed",
    terminal: true,
    sentence: "Paid. The recipient has the money.",
  },
  20: {
    label: "failed",
    terminal: true,
    sentence: "Gaian could not pay the recipient.",
  },
  21: {
    label: "cancelled",
    terminal: true,
    sentence: "The order was cancelled.",
  },
  22: {
    label: "expired",
    terminal: true,
    sentence: "The order expired before it was paid.",
  },
  99: {
    label: "unknown",
    terminal: false,
    sentence: "Gaian does not know this order's state yet.",
  },
};

export function orderStatus(code: number): {
  code: number;
  label: string;
  terminal: boolean;
  sentence: string;
} {
  const s = ORDER[code];
  // A code not in the docs is not a terminal state: keep asking.
  if (!s)
    return {
      code,
      label: "unrecognised",
      terminal: false,
      sentence: `Gaian reported a state Claus does not know (${code}).`,
    };
  return { code, ...s };
}

export const isTerminal = (code: number) => orderStatus(code).terminal;

/** Only a completed order is money that reached someone. */
export const isPaid = (code: number) => code === 10;

/**
 * POST /api/v2/orders/{id}/verify → data.status. The call answers 200
 * whatever happened, so this is the only thing that says it worked.
 */
export type VerifyOutcome = "pending" | "verified" | "failed";

export function verifyOutcome(code: number): VerifyOutcome {
  if (code === 1) return "verified";
  if (code === 0) return "pending";
  return "failed";
}

/**
 * Where a person stands in one market, in words. `NOT_STARTED` with
 * `action: contact_support` is not something more verification fixes: Gaian
 * has not opened that market for them, so the sentence says who can.
 */
export function marketWords(m: {
  status: string;
  rejectReason?: string;
  action?: string;
}): { ready: boolean; words: string } {
  if (m.status === "APPROVED")
    return { ready: true, words: "Verified. You can cash out here." };
  if (m.status === "PENDING")
    return { ready: false, words: "Gaian is checking your documents." };
  if (m.status === "REJECTED")
    return {
      ready: false,
      words: m.rejectReason
        ? `Gaian refused: ${m.rejectReason}. Contact Gaian support.`
        : "Gaian refused verification here. Contact Gaian support.",
    };
  if (m.action === "contact_support")
    return {
      ready: false,
      words:
        "Gaian has not opened this country for you. Contact Gaian support.",
    };
  if (m.status === "NOT_STARTED")
    return { ready: false, words: "Not verified yet." };
  return { ready: false, words: `Gaian reported "${m.status}".` };
}
