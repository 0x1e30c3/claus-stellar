// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { GrowPanel } from "../src/components/dashboard/screens/GrowPanel";
import type { RouterOutputs } from "../src/server/root";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// What the Grow panel promises a saver, from a view the server built: each
// pot's part, its lock kept for the Grow money, the goal counting what grows,
// the warnings, the history, and a "move from a pot" that only appears where
// the pool lends the same USDC the pots hold.

type View = Extract<RouterOutputs["stellar"]["grow"], { available: true }>;

const base: View = {
  available: true,
  network: "testnet",
  pool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
  asset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  sameAsset: false,
  address: "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU",
  walletMinor: "12000",
  valueMinor: "7700",
  principalMinor: "7000",
  earnedMinor: "700",
  valueUnits: "770000000",
  earnedUnits: "70000000",
  aprBps: 412,
  utilizationBps: 7000,
  withdrawableMinor: "7700",
  warnings: [],
  loose: { valueMinor: "2200", principalMinor: "2000", earnedMinor: "200" },
  pots: [
    {
      pot: "pos:emergency",
      label: "emergency",
      chainMinor: "30000",
      valueMinor: "5500",
      principalMinor: "5000",
      earnedMinor: "500",
      commitment: {
        until: "2027-06-01T00:00:00.000Z",
        goalMinor: "100000",
        open: false,
      },
      progressBps: 3550,
    },
  ],
  drifted: false,
  history: [
    {
      day: "2026-12-01",
      valueMinor: "7000",
      principalMinor: "7000",
      aprBps: 450,
    },
    {
      day: "2026-12-11",
      valueMinor: "7700",
      principalMinor: "7000",
      aprBps: 412,
    },
  ],
  moves: [],
};

function renderPanel(view: View) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.grow, undefined, "query"),
    view,
  );
  return renderWithTRPC(
    <GrowPanel network="testnet" address={view.address} />,
    { queryClient },
  );
}

describe("Grow panel", () => {
  it("shows each pot's part, its lock, and its goal counting what grows", () => {
    renderPanel(base);
    expect(screen.getByText("emergency")).toBeInTheDocument();
    expect(screen.getByText(/locked until 2027-06-01/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "36",
    );
    expect(screen.getByText(/36% of the goal/)).toBeInTheDocument();
    // Locked: the button is there, and it will not start a withdrawal.
    expect(screen.getByRole("button", { name: "Take back" })).toBeDisabled();
    expect(screen.getByText("Not set aside")).toBeInTheDocument();
  });

  it("draws the history, and offers no pot-to-Grow move where the asset differs", () => {
    renderPanel(base);
    expect(
      screen.getByRole("img", { name: /Worth from 2026-12-01 to 2026-12-11/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Move from a pot" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/On testnet Blend lends its own/),
    ).toBeInTheDocument();
  });

  it("offers the two-signature move where the pool lends the pots' own USDC", () => {
    renderPanel({ ...base, sameAsset: true });
    expect(
      screen.getByRole("button", { name: "Move from a pot" }),
    ).toBeInTheDocument();
  });

  it("says plainly when the pool cannot pay everything out today", () => {
    renderPanel({
      ...base,
      withdrawableMinor: "4000",
      warnings: [
        { kind: "liquidity", withdrawableMinor: "4000", valueMinor: "7700" },
      ],
    });
    expect(screen.getByText(/The pool can pay out/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is lost/)).toBeInTheDocument();
    expect(screen.getByText(/can take back now/)).toBeInTheDocument();
  });

  it("explains a position that shrank outside Claus", () => {
    renderPanel({ ...base, drifted: true });
    expect(
      screen.getByText(/taken out of Blend directly, outside Claus/),
    ).toBeInTheDocument();
  });
});
