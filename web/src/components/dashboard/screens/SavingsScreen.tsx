"use client";

import Link from "next/link";
import { DASHBOARD_PATH } from "@/lib/auth-routes";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary } from "../styles";
import { EmptyState, ErrorNote, Panel } from "./kit";
import { SavingsPanel } from "./SavingsPanel";

// Savings has its own page. It used to sit at the foot of Overview, under the
// Stellar panel, where it only appeared once the rail was on: someone who
// had not activated it yet could not find it at all, nor learn why.

export function SavingsScreen() {
  const status = trpc.stellar.status.useQuery(undefined, { retry: false });
  const s = status.data;

  if (status.error) return <ErrorNote>{status.error.message}</ErrorNote>;
  if (!s) return null;

  if (!s.configured)
    return (
      <Panel title="Savings">
        <EmptyState title="Not set up on this deployment">
          Savings runs on the Stellar rail, which this deployment has not turned
          on.
        </EmptyState>
      </Panel>
    );

  if (!s.activated)
    return (
      <Panel title="Savings">
        <EmptyState
          title="Turn on the Stellar rail first"
          action={
            <Link href={DASHBOARD_PATH} className={dashButtonPrimary}>
              Go to Overview
            </Link>
          }
        >
          Every savings position is held in the name of your own wallet, so
          there has to be one first. Activate it on Overview, under USDC on
          Stellar, then come back here to choose where your money grows.
        </EmptyState>
      </Panel>
    );

  return (
    <SavingsPanel
      network={s.network ?? "testnet"}
      address={s.activated.address}
    />
  );
}
