"use client";

import { useState } from "react";
import type { StellarNetwork } from "@/features/stellar/explorer";
import { trpc } from "@/trpc/react";
import { GrowPanel } from "./GrowPanel";
import { ErrorNote, Money } from "./kit";

// Savings: every venue on offer side by side (what it earns, its rate,
// what the owner holds there), and the chosen one opened in full below.
// The kinds are different promises (lending, a vault, a bond), so each card
// says how it pays before it says how much.

const KIND: Record<string, string> = {
  blend: "Lending",
  defindex: "Vault",
  bond: "Treasury bond",
};

const percent = (bps: number) =>
  bps === 0 ? "under 0.01%" : `${(bps / 100).toFixed(2)}%`;

export function SavingsPanel({
  network,
  address,
}: {
  network: StellarNetwork;
  address: string;
}) {
  const overview = trpc.stellar.savings.useQuery(undefined, {
    retry: false,
    refetchInterval: 120_000,
  });
  const [chosen, setChosen] = useState<string | null>(null);

  if (overview.error) return <ErrorNote>{overview.error.message}</ErrorNote>;
  const o = overview.data;
  if (!o) return null;
  if (!o.available)
    return <p className="text-sm text-(--dash-ash)">{o.reason}</p>;
  const venue = chosen ?? o.venues[0]?.id;

  return (
    <section aria-labelledby="savings-title" className="grid gap-4">
      <div className="grid gap-1">
        <h3 id="savings-title" className="text-base font-semibold">
          Savings
        </h3>
        <p className="max-w-2xl text-sm text-(--dash-ash)">
          Put money to work in one or more places. Each pays in its own way and
          carries its own risks; you sign every move in your own wallet, and the
          position is in your name. Together: <Money minor={o.totalMinor} />, of
          which <Money minor={o.earnedMinor} /> earned.
        </p>
      </div>
      <fieldset
        aria-label="Where to save"
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 border-0 p-0"
      >
        {o.venues.map((v) => {
          const on = v.id === venue;
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={on}
              onClick={() => setChosen(v.id)}
              className={`grid gap-1 border p-3 text-left text-sm ${
                on
                  ? "border-(--dash-ink) bg-(--dash-ink)/5"
                  : "border-(--dash-line-strong)"
              }`}
            >
              <span className="text-xs uppercase tracking-wide text-(--dash-ash)">
                {KIND[v.kind] ?? v.kind}
              </span>
              <span className="font-medium">{v.name}</span>
              <span>
                {v.aprBps !== null
                  ? `${percent(v.aprBps)} a year${v.aprSource === "measured" ? ", measured" : ""}`
                  : v.error
                    ? "Could not be read now"
                    : "Rate: measuring"}
              </span>
              {v.valueMinor !== null && v.valueMinor !== "0" ? (
                <span>
                  Yours: <Money minor={v.valueMinor} />
                </span>
              ) : null}
              {!v.supplyOpen && !v.error ? (
                <span className="text-(--dash-ash)">Takes no deposits now</span>
              ) : null}
              {v.restriction ? (
                <span className="text-(--dash-ash)">Not for US persons</span>
              ) : null}
            </button>
          );
        })}
      </fieldset>
      {venue ? (
        <GrowPanel
          key={venue}
          network={network}
          address={address}
          venue={venue}
        />
      ) : null}
    </section>
  );
}
