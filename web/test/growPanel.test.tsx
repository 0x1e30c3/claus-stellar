// @vitest-environment happy-dom
import { fireEvent, screen, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { GrowPanel } from "../src/components/dashboard/screens/GrowPanel";
import { SavingsPanel } from "../src/components/dashboard/screens/SavingsPanel";
import type { RouterOutputs } from "../src/server/root";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// What the Grow panel promises a saver, from a view the server built: each
// pot's part, its lock kept for the Grow money, the goal counting what grows,
// the warnings, the history, and a "move from a pot" that only appears where
// the pool lends the same USDC the pots hold.

type View = Extract<RouterOutputs["stellar"]["grow"], { available: true }>;

const venue = {
  id: "blend-testnet",
  kind: "blend" as const,
  name: "Blend · TestnetV2",
  earns: "Interest borrowers pay, at the pool's current rate.",
  risks: [
    "When the pool is fully lent, withdrawals wait until borrowers repay.",
  ],
  restriction: null,
  sameAsset: false,
};

const base: View = {
  available: true,
  network: "testnet",
  venue,
  venues: [venue],
  pool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
  asset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  sameAsset: false,
  faucet: false,
  address: "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU",
  walletMinor: "12000",
  valueMinor: "7700",
  principalMinor: "7000",
  earnedMinor: "700",
  valueUnits: "770000000",
  earnedUnits: "70000000",
  aprBps: 412,
  aprSource: "pool",
  utilizationBps: 7000,
  withdrawableMinor: "7700",
  supplyOpen: true,
  supplyReason: null,
  notes: [],
  issuerValueMinor: null,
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
      growingEverywhereMinor: "5500",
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
    getQueryKey(trpc.stellar.grow, { venue: view.venue.id }, "query"),
    view,
  );
  return renderWithTRPC(
    <GrowPanel
      network="testnet"
      address={view.address}
      venue={view.venue.id}
    />,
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
    expect(
      screen.getByRole("button", { name: "Withdraw to wallet" }),
    ).toBeDisabled();
    // The deposit action lives in a dialog; it opens on the general position,
    // with "No pot" as the default.
    fireEvent.click(
      screen.getByRole("button", { name: "Deposit from wallet" }),
    );
    expect(screen.getByText("Deposit into savings")).toBeInTheDocument();
    expect(screen.getByText("No pot")).toBeInTheDocument();
  });

  it("draws the history, and offers no pot-to-Grow move where the asset differs", () => {
    renderPanel(base);
    expect(
      screen.getByRole("img", { name: /Worth from 2026-12-01 to 2026-12-11/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Move pot → Savings" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/different token from the USDC your pots hold/),
    ).toBeInTheDocument();
  });

  it("offers the two-signature move in a dialog where the pool lends the pots' own USDC", () => {
    renderPanel({ ...base, sameAsset: true });
    fireEvent.click(screen.getByRole("button", { name: "Move pot → Savings" }));
    expect(
      screen.getByRole("heading", { name: "Move pot → Savings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Two signatures: one takes the money out/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign twice and deposit" }),
    ).toBeInTheDocument();
  });

  it("confirms taking all general savings in a dialog, not in one click", () => {
    renderPanel(base);
    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw all general savings" }),
    );
    expect(
      screen.getByRole("heading", { name: "Withdraw to wallet" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByText("$22.00"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign and withdraw all" }),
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

describe("test tokens on testnet", () => {
  it("offers Blend's faucet only where the venue takes its token and the wallet has none", () => {
    renderPanel({ ...base, faucet: true, walletMinor: "0" });
    expect(
      screen.getByRole("button", { name: "Get 1000 test USDC" }),
    ).toBeEnabled();
    expect(
      screen.getByText(/Blend's faucet hands it out on testnet/),
    ).toBeInTheDocument();
  });
  it("does not offer it once the wallet holds some, or where it does not apply", () => {
    renderPanel({ ...base, faucet: true });
    expect(
      screen.queryByRole("button", { name: "Get 1000 test USDC" }),
    ).toBeNull();
  });
});

describe("a bond, in the same panel", () => {
  const bondVenue = {
    id: "ustry",
    kind: "bond" as const,
    name: "Etherfuse USTRY · US Treasuries",
    earns: "US Treasury yield, as the token's price rises.",
    risks: ["The issuer, Etherfuse, can freeze or claw back these tokens."],
    restriction:
      "Etherfuse Stablebonds are not offered to US persons. Confirm that you may hold them.",
    sameAsset: true,
  };
  const bond: View = {
    ...base,
    venue: bondVenue,
    venues: [venue, bondVenue],
    pool: "USTRY:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4",
    aprBps: null,
    aprSource: "measuring",
    utilizationBps: null,
    notes: ["Etherfuse has frozen this token in your wallet."],
  };

  it("says buy and sell, measures its rate, and shows what can go wrong", () => {
    renderPanel(bond);
    expect(
      screen.getByRole("button", { name: "Buy from wallet" }),
    ).toBeEnabled();
    expect(
      screen.getByText(/there is not a week of readings yet/),
    ).toBeInTheDocument();
    expect(screen.getByText(/frozen this token/)).toBeInTheDocument();
    expect(screen.getByText(/can freeze or claw back/)).toBeInTheDocument();
  });

  it("will not let a purchase be signed until the owner says they may hold it", () => {
    renderPanel(bond);
    fireEvent.click(screen.getByRole("button", { name: "Buy from wallet" }));
    fireEvent.change(screen.getByLabelText(/amount/i), {
      target: { value: "10" },
    });
    const sign = screen.getByRole("button", { name: "Sign and buy" });
    expect(sign).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /not offered to US persons/ }),
    );
    expect(sign).toBeEnabled();
  });
});

describe("savings, side by side", () => {
  it("shows every venue with how it pays, and opens the first", () => {
    const queryClient = createTestQueryClient();
    const card = (over: Record<string, unknown>) => ({
      ...venue,
      valueMinor: "0",
      earnedMinor: "0",
      aprBps: 412,
      aprSource: "pool" as const,
      supplyOpen: true,
      error: null,
      ...over,
    });
    queryClient.setQueryData(
      getQueryKey(trpc.stellar.savings, undefined, "query"),
      {
        available: true,
        totalMinor: "7700",
        earnedMinor: "700",
        venues: [
          card({ valueMinor: "7700" }),
          card({
            id: "ustry",
            kind: "bond",
            name: "Etherfuse USTRY",
            aprBps: null,
            aprSource: "measuring",
            restriction: "Not offered to US persons.",
          }),
        ],
      },
    );
    queryClient.setQueryData(
      getQueryKey(trpc.stellar.grow, { venue: venue.id }, "query"),
      base,
    );
    renderWithTRPC(<SavingsPanel network="testnet" address={base.address} />, {
      queryClient,
    });
    const cards = screen
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-pressed"));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("aria-pressed", "true");
    expect(cards[0]).toHaveTextContent("Lending");
    expect(cards[0]).toHaveTextContent("4.12% a year");
    expect(cards[1]).toHaveTextContent("Treasury bond");
    expect(cards[1]).toHaveTextContent("Rate: measuring");
    expect(cards[1]).toHaveTextContent("Not for US persons");
  });
});
