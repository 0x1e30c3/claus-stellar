"use client";

import { useState } from "react";
import { post } from "@/features/payments/PayPalButton";
import type { StellarNetwork } from "@/features/stellar/explorer";
import { cn } from "@/lib/utils";
import { connectWallet, signXdr } from "./wallet";

// A shop order held in a Trustless Work escrow. The buyer's wallet signs
// each step the server hands back — create the escrow, fund it, and later
// approve and release it — and the server sends a signed step only if it is
// exactly the transaction it built for that order.

type Next = { step: string; xdr: string } | null;
export type EscrowResult = {
  escrowId: string;
  status: string;
  network: StellarNetwork;
  lastTxUrl: string | null;
  invoiceToken: string;
  next: Next;
};

const WORDS: Record<string, string> = {
  deploy: "Sign to create the escrow…",
  fund: "Sign to fund it…",
  approve: "Sign to approve…",
  release: "Sign to release the money…",
};

/** Signs and sends steps until the buyer has nothing left to sign right now. */
export async function runBuyerSteps(
  first: EscrowResult,
  payer: string,
  onStep: (words: string) => void,
): Promise<EscrowResult> {
  let current = first;
  while (current.next) {
    onStep(WORDS[current.next.step] ?? "Sign in your wallet…");
    const signed = await signXdr(current.network, current.next.xdr, payer);
    onStep("Sending to Stellar…");
    current = (await post("/api/payments/stellar/escrow/send", {
      escrowId: current.escrowId,
      signedXdr: signed,
    })) as EscrowResult;
  }
  return current;
}

const buttonClass = cn(
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5",
  "text-[15px] font-medium transition-colors",
  "focus-visible:ring-2 focus-visible:ring-current/40 focus-visible:outline-none",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

/** Buying an escrow item on a shop page. */
export function EscrowCheckout({
  network,
  start,
  label,
  className,
  disabled,
}: {
  network: StellarNetwork;
  start: (payer: string) => Promise<EscrowResult>;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  const [words, setWords] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<EscrowResult | null>(null);

  const go = async () => {
    setError(null);
    try {
      setWords("Choose a wallet…");
      const payer = await connectWallet(network);
      setWords("Preparing the escrow…");
      setDone(await runBuyerSteps(await start(payer), payer, setWords));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That did not work. Try again.",
      );
    } finally {
      setWords(null);
    }
  };

  if (done)
    return (
      <p className="rounded-xl border border-current/15 p-4 text-sm">
        Paid into escrow. The money is held until you confirm the order arrived
        —{" "}
        <a
          className="underline underline-offset-2"
          href={`/i/${done.invoiceToken}`}
        >
          keep this page
        </a>{" "}
        to release it.
      </p>
    );

  return (
    <div className="grid gap-3">
      <button
        type="button"
        onClick={go}
        disabled={disabled || words !== null}
        className={cn(
          buttonClass,
          "bg-foreground text-background hover:bg-foreground/90",
          className,
        )}
      >
        {words ?? label}
      </button>
      <p className="text-center text-[11px] tracking-[0.1em] uppercase opacity-60">
        USDC held in escrow by Trustless Work · released when you say it arrived
      </p>
      {error ? (
        <p className="text-sm font-medium" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** On the order's invoice page: fund a half-finished escrow, or approve and release it. */
export function EscrowRelease({
  escrow,
  onChange,
}: {
  escrow: EscrowResult & { buyer: string };
  onChange: () => void;
}) {
  const [words, setWords] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const step =
    escrow.status === "funding"
      ? "fund"
      : escrow.status === "delivered"
        ? "approve"
        : null;

  const go = async () => {
    if (!step) return;
    setError(null);
    try {
      setWords("Choose the wallet that paid…");
      const payer = await connectWallet(escrow.network);
      if (payer !== escrow.buyer)
        throw new Error("Connect the wallet that paid for this order.");
      const first = (await post("/api/payments/stellar/escrow/step", {
        escrowId: escrow.escrowId,
        step,
      })) as { step: string; xdr: string };
      await runBuyerSteps({ ...escrow, next: first }, payer, setWords);
      onChange();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That did not work. Try again.",
      );
    } finally {
      setWords(null);
    }
  };

  const sentence: Record<string, string> = {
    deploying:
      "The escrow was not created. Start the order again from the shop.",
    funding: "The escrow exists but is not funded yet.",
    funded: "Paid into escrow. Waiting for the merchant to send it.",
    delivered:
      "The merchant says it is on its way. Arrived? Approve and release the money.",
    released: "Released to the merchant. Thank you.",
    disputed: "In dispute; the platform will resolve it.",
    failed: "This escrow did not match the order and was stopped.",
  };

  return (
    <div className="grid gap-3 rounded-xl border border-current/15 p-4 text-sm">
      <p>{sentence[escrow.status] ?? escrow.status}</p>
      {escrow.lastTxUrl ? (
        <a
          className="underline underline-offset-2"
          href={escrow.lastTxUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Latest escrow transaction on Stellar
        </a>
      ) : null}
      {step ? (
        <button
          type="button"
          onClick={go}
          disabled={words !== null}
          className={cn(
            buttonClass,
            "bg-foreground text-background hover:bg-foreground/90",
          )}
        >
          {words ??
            (step === "fund"
              ? "Fund the escrow"
              : "It arrived — approve & release")}
        </button>
      ) : null}
      {error ? (
        <p className="font-medium" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
