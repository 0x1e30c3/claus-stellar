"use client";

import { DashboardGuard } from "@/components/dashboard/DashboardGuard";
import { SavingsScreen } from "@/components/dashboard/screens/SavingsScreen";

export default function DashboardSavingsPage() {
  return (
    <DashboardGuard
      title="Savings"
      description="Put money to work in a lending pool, a vault or a Treasury bond, signed in your own wallet."
    >
      {() => <SavingsScreen />}
    </DashboardGuard>
  );
}
