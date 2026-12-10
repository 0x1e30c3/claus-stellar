import { z } from "zod";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "@/server/modules/payments/payments.errors";
import { stellarConfig } from "@/server/modules/stellar/stellar.config";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
  StellarOffError,
  TxFailedError,
  TxPendingError,
} from "@/server/modules/stellar/stellar.errors";

// The Stellar rail's public routes share one way of saying no: every domain
// error is a sentence with its own status, and anything else is a 500.

export const payError = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

/** A per-payer bucket for rate limiting: the proxy's client address. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return (
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

export const address = z
  .string()
  .regex(/^G[A-Z2-7]{55}$/, "A Stellar G-address.");

export function stellarOff(): Response | null {
  try {
    return stellarConfig()
      ? null
      : payError(
          503,
          "stellar_not_configured",
          "USDC payments are not set up here.",
        );
  } catch (error) {
    return payError(503, "stellar_not_configured", (error as Error).message);
  }
}

export function stellarFailure(error: unknown): Response {
  if (error instanceof PaymentNotFoundError)
    return payError(404, "not_found", error.message);
  if (error instanceof InvoiceNotPayableError)
    return payError(409, "not_payable", error.message);
  if (error instanceof NotActivatedError)
    return payError(409, "not_activated", error.message);
  if (error instanceof PayerNotReadyError)
    return payError(409, "payer_not_ready", error.message);
  if (error instanceof ChainMismatchError)
    return payError(422, "chain_mismatch", error.message);
  if (error instanceof TxPendingError)
    return payError(202, "pending", error.message);
  if (error instanceof TxFailedError)
    return payError(502, "tx_failed", error.message);
  if (error instanceof StellarOffError)
    return payError(503, "stellar_not_configured", error.message);
  throw error;
}
