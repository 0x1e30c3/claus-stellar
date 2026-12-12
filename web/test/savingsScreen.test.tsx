// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { SavingsScreen } from "../src/components/dashboard/screens/SavingsScreen";
import { DASHBOARD_PATH } from "../src/lib/auth-routes";
import type { StellarStatus } from "../src/server/modules/stellar/stellar.service";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// Savings has its own page, and that page has to say something to someone
// who cannot use it yet: it used to be invisible until the rail was on.

function renderWith(status: StellarStatus) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.status, undefined, "query"),
    status,
  );
  return renderWithTRPC(<SavingsScreen />, { queryClient });
}

const off: StellarStatus = {
  configured: true,
  network: "testnet",
  contractId: "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2",
  usdcSac: null,
  activated: null,
};

describe("the Savings page", () => {
  it("sends someone without an activated wallet to turn it on", () => {
    renderWith(off);
    expect(screen.getByText("Turn on the Stellar rail first")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Go to Overview" }).getAttribute("href"),
    ).toBe(DASHBOARD_PATH);
  });

  it("says so when the deployment has no rail at all", () => {
    renderWith({ ...off, configured: false, network: null, contractId: null });
    expect(screen.getByText("Not set up on this deployment")).toBeTruthy();
  });
});
