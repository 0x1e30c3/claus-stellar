// @vitest-environment happy-dom
import { fireEvent, screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { describe, expect, it } from "vitest";
import { SwapPanel } from "../src/components/dashboard/markets/SwapPanel";
import type { SwapWallet } from "../src/server/modules/stellar/swap.service";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// The swap box on XLM/USDC. What it may offer is what the wallet can spend,
// and the button stays off until there is a quote for the amount typed.

const wallet: SwapWallet = {
  available: true,
  network: "testnet",
  address: "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVW",
  usdc: "USDC:GISSUER",
  exists: true,
  xlmUnits: "100000000000",
  spendableXlmUnits: "99840000000",
  usdcUnits: "250000000",
  usdcTrustline: true,
  slippageChoices: [50, 100, 300],
};

function renderWith(data: SwapWallet) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.swapWallet, undefined, "query"),
    data,
  );
  return renderWithTRPC(<SwapPanel />, { queryClient });
}

describe("the swap box", () => {
  it("says why there is no swap before the rail is on", () => {
    renderWith({ available: false, reason: "Turn on the Stellar rail first." });
    expect(screen.getByText("Turn on the Stellar rail first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Swap/ })).toBeNull();
  });

  it("says it trades the wallet, not Claus balances", () => {
    renderWith(wallet);
    expect(screen.getByText(/Claus balances are not touched/)).toBeTruthy();
  });

  it("fills Max with what can be spent, not what is held", () => {
    renderWith(wallet);
    fireEvent.click(screen.getByRole("button", { name: "Sell XLM" }));
    fireEvent.click(screen.getByRole("button", { name: "Max" }));
    expect((screen.getByPlaceholderText("0") as HTMLInputElement).value).toBe(
      "9984",
    );
    expect(screen.getByText(/9,984\.00 XLM can be spent/)).toBeTruthy();
  });

  it("refuses more than the wallet holds, in a sentence", () => {
    renderWith(wallet);
    fireEvent.change(screen.getByPlaceholderText("0"), {
      target: { value: "26" },
    });
    expect(
      screen.getByText("That is more USDC than your wallet holds."),
    ).toBeTruthy();
    const go = screen.getByRole("button", {
      name: "Swap USDC for XLM",
    }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
  });

  it("will not buy with USDC a wallet cannot hold", () => {
    renderWith({ ...wallet, usdcTrustline: false, usdcUnits: "0" });
    expect(screen.getByText(/cannot hold USDC yet/)).toBeTruthy();
  });
});
