// The Stellar rail's one unit conversion. Claus invoices are in USD cents;
// USDC on Stellar has 7 decimals; claus_router only accepts whole cents.
// This file is the only place base units appear in TypeScript — they are
// converted at the chain's edge and never stored in a money column.

import { toDecimal } from "../invoices/money";

/** USDC base units per cent (7 decimals − 2). Same constant as the contract's `UNIT`. */
export const UNIT = 100_000n;

/** Cents → USDC base units. */
export function centsToUnits(cents: bigint): bigint {
  if (cents < 0n) throw new Error("A payment is never negative.");
  return cents * UNIT;
}

/**
 * USDC base units → cents. Throws on a fraction of a cent rather than
 * rounding: the contract refuses those, so one arriving here means the
 * event is not what we think it is.
 */
export function unitsToCents(units: bigint): bigint {
  if (units % UNIT !== 0n)
    throw new Error(`${units} base units is not a whole number of cents.`);
  return units / UNIT;
}

/** 250000000n → "25.00 USDC". */
export function formatUsdc(units: bigint): string {
  return `${toDecimal(unitsToCents(units))} USDC`;
}

/**
 * Formats wallet or DEX USDC units (7 decimals) by flooring sub-cent dust,
 * for display only (never for contract accounting).
 */
export function formatUsdcDown(units: bigint): string {
  if (units < 0n) throw new Error("A payment is never negative.");
  return `${toDecimal(units / UNIT)} USDC`;
}
