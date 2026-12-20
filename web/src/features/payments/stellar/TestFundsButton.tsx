"use client";

import { useState } from "react";
import { ClausLoader } from "@/components/dashboard/screens/kit";
import { post } from "@/features/payments/post";
import { type StellarNetwork, txUrl } from "@/features/stellar/explorer";
import { formatUsdcDown } from "@/features/stellar/units";
import { connectWallet, signXdr } from "./wallet";

// Testnet only: puts test USDC in the payer's own wallet so the demo can be
// paid without a trip to Circle's captcha. Friendbot creates the account if
// it is new, then the wallet signs one trade of test lumens into USDC. The
// server builds it and checks it; it never holds a key.

type Step = "idle" | "connecting" | "preparing" | "signing" | "sending";

const WORDS: Record<Step, string> = {
  idle: "",
  connecting: "Choose a wallet…",
  preparing: "Asking Friendbot and the order book…",
  signing: "Sign in your wallet…",
  sending: "Trading test lumens for USDC…",
};

export function TestFundsButton({ network }: { network: StellarNetwork }) {
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; units: string } | null>(
    null,
  );

  if (network !== "testnet") return null;

  const run = async () => {
    setError(null);
    try {
      setStep("connecting");
      const address = await connectWallet(network);
      setStep("preparing");
      const offer = (await post("/api/payments/stellar/faucet", {
        address,
      })) as { xdr: string };
      setStep("signing");
      const signedXdr = await signXdr(network, offer.xdr, address);
      setStep("sending");
      const sent = (await post("/api/payments/stellar/faucet", {
        address,
        signedXdr,
      })) as { hash: string; receivedUnits: string };
      setDone({ hash: sent.hash, units: sent.receivedUnits });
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

  if (done)
    return (
      <p className="text-center text-sm" role="status">
        {formatUsdcDown(BigInt(done.units))} of test money is in your wallet.{" "}
        <a
          href={txUrl(network, done.hash)}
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
    <div className="grid gap-1.5 text-sm">
      {busy ? (
        <ClausLoader
          label={WORDS[step]}
          hint="Confirm in your Stellar wallet extension."
        />
      ) : (
        <>
          <div>
            <button
              type="button"
              onClick={run}
              className="inline-flex items-center rounded-full border border-(--dash-line-strong) bg-(--dash-surface) px-3.5 py-1.5 text-xs font-medium text-(--dash-fg) transition-colors hover:bg-(--dash-bg)"
            >
              Get test USDC for your wallet
            </button>
          </div>
          <p className="text-xs text-(--dash-ash)">
            Testnet only: funds XLM if needed, adds the USDC trustline, and
            swaps into test USDC in one signature.
          </p>
        </>
      )}
      {busy || error ? null : (
        <p className="text-xs opacity-70">
          Testnet only, no real money. Set your wallet to testnet first.
        </p>
      )}
      {error ? (
        <p className="font-medium" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
