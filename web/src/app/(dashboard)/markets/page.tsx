"use client";

import { DashboardGuard } from "@/components/dashboard/DashboardGuard";
import { MarketsScreen } from "@/components/dashboard/screens/MarketsScreen";

export default function DashboardMarketsPage() {
  return (
    <DashboardGuard
      title="Markets"
      description="Currency rates from an on-chain oracle, and what USDC buys on the Stellar DEX right now."
    >
      {() => <MarketsScreen />}
    </DashboardGuard>
  );
}
