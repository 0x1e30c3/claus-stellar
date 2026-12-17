"use client";

import { useState } from "react";
import { post } from "@/features/payments/post";
import { type StellarNetwork, txUrl } from "@/features/stellar/explorer";
import { cn } from "@/lib/utils";
import { trpc } from "@/trpc/react";
import { TestFundsButton } from "./TestFundsButton";
import { connectWallet, signXdr, txHash } from "./wallet";

// Paying: USDC on Stellar, through claus_router. The payer
// connects their own wallet, the server builds the `pay` transaction for
// what is still owed, the wallet signs it, and the server sends it and reads
// the result back from the chain. The contract divides the money on arrival
// — tax, pots, platform fee — before the merchant ever holds it.
//
// It is the only way to pay, so for a merchant who has not turned the rail
// on it says so instead of rendering a button that cannot work.

export type StellarOrder = {
  paymentId: string;
  xdr: string;
  network: StellarNetwork;
};

type Step =
  | "idle"
  | "connecting"
  | "preparing"
  | "signing"
  | "sending"
  | "confirming";

const WORDS: Record<Step, string> = {
  idle: "",
  connecting: "Choose a wallet…",
  preparing: "Preparing the payment…",
  signing: "Sign in your wallet…",
  sending: "Sending to Stellar…",
  confirming: "Waiting for the ledger…",
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Submit, and if the ledger has not closed yet, ask again by hash. */
export async function sendAndConfirm(
  order: StellarOrder,
  signed: string,
  onStep: (step: Step) => void,
): Promise<string> {
  onStep("sending");
  const hash = await txHash(order.network, signed);
  let result = await post("/api/payments/stellar/submit", {
    paymentId: order.paymentId,
    signedXdr: signed,
  });
  for (let i = 0; i < 10 && isPending(result); i++) {
    onStep("confirming");
    await wait(3000);
    result = await post("/api/payments/stellar/confirm", {
      paymentId: order.paymentId,
      txHash: hash,
    });
  }
  if (isPending(result))
    throw new Error(
      "The ledger has not confirmed it yet. It will be recorded on its own; you can close this page.",
    );
  return hash;
}

const isPending = (r: Record<string, unknown>) =>
  (r.error as { code?: string } | undefined)?.code === "pending";

export function StellarPayButton({
  username,
  start,
  onPaid,
  label = "Pay with USDC",
  className,
  disabled = false,
}: {
  /** The merchant, to ask whether they take USDC. */
  username: string;
  /** Opens the payment for this payer's address; the server names the amount. */
  start: (payer: string) => Promise<StellarOrder>;
  onPaid?: (hash: string) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  const rail = trpc.stellar.rail.useQuery(
    { username },
    { staleTime: 60_000, retry: false },
  );
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<{
    hash: string;
    network: StellarNetwork;
  } | null>(null);

  if (rail.isLoading) return null;
  // The only rail, so a merchant who has not turned it on is said, not hidden:
  // an empty space where the button should be reads as a broken page.
  if (!rail.data?.enabled || !rail.data.network)
    return (
      <p className="rounded-xl border border-current/15 p-4 text-sm">
        @{username} does not take payments yet. They turn on USDC payments from
        their dashboard.
      </p>
    );
  const network = rail.data.network;

  const pay = async () => {
    setError(null);
    try {
      setStep("connecting");
      const payer = await connectWallet(network);
      setStep("preparing");
      const order = await start(payer);
      setStep("signing");
      const signed = await signXdr(order.network, order.xdr, payer);
      const hash = await sendAndConfirm(order, signed, setStep);
      setPaid({ hash, network: order.network });
      onPaid?.(hash);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That did not work. Try again.",
      );
    } finally {
      setStep("idle");
    }
  };

  if (paid)
    return (
      <p className="rounded-xl border border-current/15 p-4 text-sm">
        Paid in USDC.{" "}
        <a
          href={txUrl(paid.network, paid.hash)}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
        >
          See it on Stellar
        </a>
      </p>
    );

  const busy = step !== "idle";
  return (
    <div className="grid gap-3">
      <button
        type="button"
        onClick={pay}
        disabled={disabled || busy}
        aria-busy={busy}
        className={cn(
          "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5",
          "text-[15px] font-medium transition-colors",
          "border border-current/25 hover:bg-current/5",
          "focus-visible:ring-2 focus-visible:ring-current/40 focus-visible:outline-none",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        {busy ? WORDS[step] : label}
      </button>
      <p className="text-center text-[11px] tracking-[0.1em] uppercase opacity-60">
        {network === "testnet" ? "Stellar testnet · " : "Stellar · "}
        Your own wallet · split on arrival
      </p>
      {busy ? null : <TestFundsButton network={network} />}
      {error ? (
        <p className="text-sm font-medium" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
