"use client";

import { use } from "react";
import { DashboardGuard } from "@/components/dashboard/DashboardGuard";
import { MarketDetailScreen } from "@/components/dashboard/screens/MarketDetailScreen";

export default function DashboardMarketPage({
  params,
}: {
  params: Promise<{ market: string }>;
}) {
  const { market } = use(params);
  return (
    <DashboardGuard
      title="Markets"
      description="One market in full: its price over time, and on the DEX its order book and trades."
    >
      {() => <MarketDetailScreen slug={market} />}
    </DashboardGuard>
  );
}
