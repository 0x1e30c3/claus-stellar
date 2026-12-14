"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ADVISOR_PARAM } from "@/components/dashboard/AdvisorLauncher";
import { DASHBOARD_PATH } from "@/lib/auth-routes";

// The Advisor is a panel on every page now (AdvisorLauncher), not a page.
// This address is kept so a bookmark or an old link still lands somewhere
// useful: on the Overview, with the Advisor open.
export default function DashboardAgentsPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`${DASHBOARD_PATH}?${ADVISOR_PARAM}=open`);
  }, [router]);
  return null;
}
