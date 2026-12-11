"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { contractUrl, type StellarNetwork } from "@/features/stellar/explorer";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { ErrorNote, Money } from "./kit";
import { useRound } from "./stellarRound";

// Grow: savings lent in a Blend pool, where borrowers pay interest on them.
// Everything on this panel is read from the pool when it is shown; the only
// thing Claus remembers is what went in and came out, so it can say what the
// pool paid. The position is the owner's own, in their wallet's name.

const label =
  "text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase";

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;

function Figure({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 border-r border-(--dash-line) px-5 py-4 last:border-r-0">
      <span className={label}>{name}</span>
      <span className="text-2xl font-light tracking-[-0.02em]">{children}</span>
    </div>
  );
}

export function GrowPanel({
  network,
  address,
}: {
  network: StellarNetwork;
  address: string;
}) {
  const view = trpc.stellar.grow.useQuery(undefined, {
    retry: false,
    refetchInterval: 60_000,
  });
  const prepare = trpc.stellar.prepareGrow.useMutation();
  const complete = trpc.stellar.completeGrow.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  const [mode, setMode] = useState<"supply" | "withdraw" | null>(null);
  const [amount, setAmount] = useState("");

  const v = view.data;
  if (view.isLoading) return null;
  if (view.error)
    return (
      <section className="border-t border-(--dash-line) p-5">
        <ErrorNote>{view.error.message}</ErrorNote>
      </section>
    );
  if (!v?.available) return null;

  const earned = BigInt(v.earnedMinor);
  const hasPosition = BigInt(v.valueUnits) > 0n;

  return (
    <section
      aria-labelledby="grow-title"
      className="grid border-t border-(--dash-line)"
    >
      <div className="grid gap-1 px-5 pt-5">
        <h3 id="grow-title" className="text-base font-semibold">
          Grow your savings
        </h3>
        <p className="max-w-2xl text-sm text-(--dash-ash)">
          Lend USDC in a{" "}
          <a
            className="underline underline-offset-2"
            href={contractUrl(network, v.pool)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Blend pool
          </a>{" "}
          and borrowers pay you interest on it, every second. You sign each move
          in your own wallet, the position is in your name, and you can take it
          back whenever the pool has the cash.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-2 border-y border-(--dash-line) sm:grid-cols-4">
        <Figure name="Worth now">
          <Money minor={v.valueMinor} />
        </Figure>
        <Figure name="You put in">
          <Money minor={v.principalMinor} />
        </Figure>
        <Figure name="Earned">
          {earned >= 0n ? "+" : ""}
          <Money minor={v.earnedMinor} />
        </Figure>
        <Figure name="Rate now">{percent(v.aprBps)}</Figure>
      </div>

      <div className="grid gap-4 p-5">
        <p className="text-sm text-(--dash-ash)">
          {percent(v.aprBps)} a year at today&rsquo;s borrowing (
          {percent(v.utilizationBps)} of the pool is lent out). The rate moves
          with every loan and repayment; it is a reading, not a promise.
          {v.sameAsset
            ? " This pool lends the same USDC your pots hold: withdraw from a pot to your wallet first, then grow it."
            : " On testnet Blend lends its own test USDC, not the Circle USDC your pots hold, so Grow uses that token from your wallet. On mainnet it is the same USDC."}
        </p>
        <p className="text-sm">
          In your wallet: <Money minor={v.walletMinor} /> of the pool&rsquo;s
          USDC.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={dashButtonSecondary}
            onClick={() => setMode((m) => (m === "supply" ? null : "supply"))}
          >
            Grow
          </button>
          {hasPosition ? (
            <>
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() =>
                  setMode((m) => (m === "withdraw" ? null : "withdraw"))
                }
              >
                Take some back
              </button>
              <button
                type="button"
                className={dashButtonSecondary}
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      prepare.mutateAsync({ kind: "withdraw", amount: null }),
                    (signedXdr) => complete.mutateAsync({ signedXdr }),
                  )
                }
              >
                Take it all back
              </button>
            </>
          ) : null}
        </div>

        {mode ? (
          <form
            className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => prepare.mutateAsync({ kind: mode, amount }),
                (signedXdr) => complete.mutateAsync({ signedXdr }),
              ).then(() => setAmount(""));
            }}
          >
            <label className="grid gap-1.5 text-sm">
              <span className={label}>
                {mode === "supply" ? "Amount to grow" : "Amount to take back"}{" "}
                (USDC)
              </span>
              <Input
                value={amount}
                inputMode="decimal"
                placeholder="100.00"
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <div>
              <button
                type="submit"
                className={dashButtonPrimary}
                disabled={busy || !amount.trim()}
              >
                {busy
                  ? "Waiting for your wallet…"
                  : mode === "supply"
                    ? "Sign and grow"
                    : "Sign and take back"}
              </button>
            </div>
          </form>
        ) : null}
        {feedback}

        <p className="text-xs text-(--dash-ash)">
          Lending carries risk: Blend is a third-party contract, and money in it
          is outside your locked pots and outside Claus&rsquo;s books. Claus
          only builds the transaction and reads the result back.
        </p>

        {v.moves.length > 0 ? (
          <ul className="grid gap-1 text-sm">
            {v.moves.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {m.kind === "supply" ? "Grew" : "Took back"} {m.amount} USDC ·{" "}
                  {new Date(m.at).toLocaleDateString()}
                </span>
                <a
                  className="underline underline-offset-2"
                  href={m.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  On Stellar
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
