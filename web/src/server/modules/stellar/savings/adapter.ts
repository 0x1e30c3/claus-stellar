import "server-only";
import { Address } from "@stellar/stellar-sdk";
import type { Venue } from "../../../../features/savings/venues";
import type { GrowKind } from "../../../../features/stellar/blend";

// What every savings venue answers, so the service above it (pots, locks,
// allowances, snapshots, warnings) is written once. An adapter only knows its
// protocol: how to read a position, how to build a move for the owner's
// wallet, how to recognise a signed move as one it would have built, and how
// to read back from the chain what actually moved.

export type Position = {
  /** The owner's whole position, in the venue's own share unit. */
  shares: bigint;
  /** Shares → base units of USDC at today's price. */
  worth: (shares: bigint) => bigint;
  /** How much of the deposit token the owner's wallet holds. */
  walletUnits: bigint;
  /** The rate, when the venue publishes one (Blend's curve). */
  aprBps: number | null;
  utilizationBps: number | null;
  /** Cash the venue could pay out right now, when it can be known. */
  cashUnits: bigint | null;
  /** Price per share ×1e12, kept daily to measure a rate. */
  priceE12: bigint | null;
  /** Whether a new deposit would be accepted, and if not, why. */
  supplyOpen: boolean;
  supplyReason: string | null;
  /** Plain sentences about the venue's state right now. */
  notes: string[];
  /** For a bond: the issuer's own value of the position, beside the market's. */
  issuerValueUnits: bigint | null;
};

/** What a signed transaction asks to move, in the venue's terms. */
export type Asked =
  | { kind: "supply"; units: bigint }
  | { kind: "withdraw"; units: bigint }
  | { kind: "withdraw"; shares: bigint }
  | { kind: "withdraw"; everything: true };

export type Moved = { kind: GrowKind; units: bigint; shares: bigint };

export type WithdrawPlan = {
  /** USDC to take back, or null for all the allowance gives. */
  units: bigint | null;
  maxShares: bigint;
  /** Nothing is set aside: the venue's own "everything" may be used. */
  whole: boolean;
};

export interface Adapter {
  position(venue: Venue, address: string): Promise<Position>;
  prepareSupply(venue: Venue, address: string, units: bigint): Promise<string>;
  prepareWithdraw(
    venue: Venue,
    address: string,
    plan: WithdrawPlan,
    position: Position,
  ): Promise<string>;
  /** Throws ChainMismatchError for anything this adapter would not build. */
  asked(venue: Venue, address: string, signedXdr: string): Asked;
  /** Sends it and reads back what moved, from the chain. */
  complete(
    venue: Venue,
    address: string,
    signedXdr: string,
  ): Promise<{ hash: string; moved: Moved }>;
}

export const addr = (a: string) => new Address(a).toScVal();
