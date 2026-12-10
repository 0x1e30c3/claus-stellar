import "server-only";
import type { Allocation } from "../../../features/split/evaluate";
import { settleCapture } from "../ledger/settlement.service";
import { topics } from "./topics";

// One handler per topic. A handler must be safe to run again: the worker
// retries after a crash, and the same work may be queued twice.

export type Handler = (payload: Record<string, unknown>) => Promise<unknown>;

const str = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key];
  if (typeof value !== "string" || !value)
    throw new Error(`Outbox payload is missing "${key}"`);
  return value;
};

/** A split that already happened on chain, carried as strings in the payload. */
function chainAllocations(value: unknown): Allocation[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value))
    throw new Error("Outbox allocations are not a list");
  return value.map((item: Record<string, unknown>) => ({
    ruleId: null,
    name: String(item.name),
    target: String(item.target),
    amountMinor: BigInt(String(item.amountMinor)),
  }));
}

export const handlers: Record<string, Handler> = {
  // Settling again is harmless: the posting id comes from the capture.
  [topics.settleCapture]: async (payload) =>
    settleCapture({
      owner: str(payload, "owner"),
      captureId: str(payload, "captureId"),
      invoiceId: str(payload, "invoiceId"),
      grossMinor: BigInt(str(payload, "grossMinor")),
      currency: str(payload, "currency"),
      allocations: chainAllocations(payload.allocations),
    }),
};
