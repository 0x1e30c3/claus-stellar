// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { MarketsScreen } from "../src/components/dashboard/screens/MarketsScreen";
import type { CashOutRates } from "../src/server/modules/gaian/gaian.service";
import type { MarketWatch } from "../src/server/modules/stellar/markets.service";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// Market watch shows what its sources said, and only that: a row whose
// source would not answer says why instead of showing a number.

// Figures as read from testnet on 2026-12-12.
const watch: MarketWatch = {
  available: true,
  network: "testnet",
  sampleUnits: "1000000000",
  checkedAt: "2026-12-12T04:59:46.222Z",
  currencies: {
    oracle: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
    reason: null,
    rows: [
      {
        code: "EUR",
        name: "Euro",
        usdE7: "10820000",
        timestamp: Math.floor(Date.now() / 1000) - 300,
        reason: null,
      },
      {
        code: "ARS",
        name: "Argentine peso",
        usdE7: null,
        timestamp: null,
        reason: "Reflector lists ARS but has no price for it.",
      },
    ],
  },
  crypto: {
    oracle: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    reason: null,
    rows: [
      {
        code: "BTC",
        name: "Bitcoin",
        usdE7: "475610555168",
        timestamp: Math.floor(Date.now() / 1000) - 279,
        reason: null,
      },
    ],
  },
  assets: [
    {
      symbol: "XLM",
      name: "Stellar lumens",
      asset: "native",
      usdE7: "1105304",
      boughtUnits: "9047282279",
      reason: null,
    },
  ],
};

const notConnected: CashOutRates = {
  available: false,
  reason: "Cash-out through Gaian is not set up on this deployment.",
};

function renderWith(data: MarketWatch, rates: CashOutRates = notConnected) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.markets, undefined, "query"),
    data,
  );
  queryClient.setQueryData(
    getQueryKey(trpc.gaian.rates, undefined, "query"),
    rates,
  );
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.savings, undefined, "query"),
    { available: false },
  );
  return renderWithTRPC(<MarketsScreen />, { queryClient });
}

describe("Markets", () => {
  it("prints the oracle's rate both ways, and how old it is", () => {
    renderWith(watch);
    expect(screen.getByText("$1.0820")).toBeTruthy();
    expect(
      screen.getByText(/\$1 buys 0\.9242 EUR · published 5 min ago/),
    ).toBeTruthy();
  });

  it("says why a row has no price instead of inventing one", () => {
    renderWith(watch);
    expect(
      screen.getByText("Reflector lists ARS but has no price for it."),
    ).toBeTruthy();
  });

  it("prices an asset from what the sample actually bought", () => {
    renderWith(watch);
    expect(screen.getByText("$0.1105")).toBeTruthy();
    expect(screen.getByText("100 USDC buys 904.7282 XLM")).toBeTruthy();
  });

  it("warns that a testnet order book is not a market", () => {
    renderWith(watch);
    expect(screen.getByText(/anyone can\s+move/)).toBeTruthy();
  });

  it("says so when the deployment has no rail", () => {
    renderWith({
      available: false,
      reason: "This deployment has not turned the Stellar rail on.",
    });
    expect(screen.getByText("Not set up on this deployment")).toBeTruthy();
  });

  it("lists the crypto feed, without a per-dollar line for a coin", () => {
    renderWith(watch);
    expect(screen.getByText("$47,561.06")).toBeTruthy();
    expect(screen.queryByText(/\$1 buys .* BTC/)).toBeNull();
  });

  it("says when a whole feed did not answer, and still shows the rest", () => {
    renderWith({
      ...watch,
      crypto: { ...watch.crypto, rows: [], reason: "Simulation failed." },
    });
    expect(screen.getByText("The oracle did not answer")).toBeTruthy();
    expect(screen.getByText("$1.0820")).toBeTruthy();
  });

  describe("Cash out, via Gaian", () => {
    // Rates as the sandbox quoted them on 2026-12-12 (docs/GAIAN.md §2.2).
    const rates: CashOutRates = {
      available: true,
      sandbox: true,
      unreadable: [],
      rates: [
        {
          country: "BR",
          name: "Brazil",
          currency: "BRL",
          rateE7: "53500000",
          capturedAt: "t",
        },
        {
          country: "VN",
          name: "Vietnam",
          currency: "VND",
          rateE7: "258050000000",
          capturedAt: "t",
        },
      ],
    };
    const withBrl: MarketWatch = watch.available
      ? {
          ...watch,
          currencies: {
            ...watch.currencies,
            rows: [
              ...watch.currencies.rows,
              {
                code: "BRL",
                name: "Brazilian real",
                usdE7: "1800000",
                timestamp: Math.floor(Date.now() / 1000),
                reason: null,
              },
            ],
          },
        }
      : watch;

    it("prints Gaian's rate and how far it is from Reflector's", () => {
      renderWith(withBrl, rates);
      expect(screen.getByText("5.3500")).toBeTruthy();
      expect(
        screen.getByText(
          /\$1 buys 5\.5556 BRL at Reflector · Gaian pays 3\.69% less/,
        ),
      ).toBeTruthy();
      expect(screen.getByText(/From Gaian's sandbox/)).toBeTruthy();
    });

    it("says there is nothing to compare with rather than guessing", () => {
      renderWith(withBrl, rates);
      expect(screen.getByText("25,805.00")).toBeTruthy();
      expect(screen.getByText(/does not price this currency/)).toBeTruthy();
    });

    it("says why when Gaian is not connected, and the rest still loads", () => {
      renderWith(watch);
      expect(screen.getByText("Not connected")).toBeTruthy();
      expect(screen.getByText("$1.0820")).toBeTruthy();
    });
  });
});
