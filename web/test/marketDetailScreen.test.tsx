// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { describe, expect, it } from "vitest";
import { MarketDetailScreen } from "../src/components/dashboard/screens/MarketDetailScreen";
import type { MarketDetail } from "../src/server/modules/stellar/markets.service";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// One market in full. What is on the screen is what the source said: the
// book as Horizon holds it, the trades as they filled, the oracle's history
// as far back as it still answers, and a sentence where any of it is missing.

const now = Math.floor(Date.now() / 1000);

// The XLM/USDC book and trades as testnet held them on 2026-12-12.
const dex: MarketDetail = {
  available: true,
  kind: "dex",
  network: "testnet",
  code: "XLM",
  name: "Stellar lumens",
  base: "native",
  counter: "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  counterCode: "USDC",
  bids: [
    {
      priceE7: "1080000",
      baseUnits: "4702329693759",
      depthUnits: "4702329693759",
    },
  ],
  asks: [
    {
      priceE7: "1188000",
      baseUnits: "15283053755",
      depthUnits: "15283053755",
    },
  ],
  spreadBps: "909",
  trades: [
    {
      id: "26653802534830081-0",
      at: new Date((now - 120) * 1000).toISOString(),
      side: "sell",
      priceE7: "23917797",
      baseUnits: "500000000",
      counterUnits: "1195889897",
    },
    {
      id: "26649872639729666-0",
      at: new Date((now - 3600) * 1000).toISOString(),
      side: "buy",
      priceE7: "23917875",
      baseUnits: "1165933188",
      counterUnits: "2788664532",
    },
  ],
  candles: [
    {
      t: now - 7200,
      openE7: "23929201",
      highE7: "23929201",
      lowE7: "23925304",
      closeE7: "23925304",
      baseUnits: "41718770611",
      trades: 6,
    },
  ],
  day: {
    highE7: "23929201",
    lowE7: "1080000",
    baseUnits: "123989053211",
    trades: 220,
    changeBps: "-4",
  },
  checkedAt: new Date().toISOString(),
  reason: null,
};

const oracle: MarketDetail = {
  available: true,
  kind: "oracle",
  network: "testnet",
  source: "fx",
  code: "EUR",
  name: "Euro",
  oracle: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
  points: [
    { t: now - 21 * 3600, priceE7: "10855000" },
    { t: now - 300, priceE7: "10820000" },
  ],
  changeBps: "-32",
  hoursKept: 21,
  checkedAt: new Date().toISOString(),
  reason: null,
};

function renderWith(
  slug: string,
  input: { source: "fx" | "crypto" | "dex"; code: string },
  data: MarketDetail,
) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.market, input, "query"),
    data,
  );
  // The swap box on XLM/USDC reads the wallet; here the rail is off.
  queryClient.setQueryData(
    getQueryKey(trpc.stellar.swapWallet, undefined, "query"),
    { available: false, reason: "Turn on the Stellar rail first." },
  );
  return renderWithTRPC(<MarketDetailScreen slug={slug} />, { queryClient });
}

describe("a DEX market", () => {
  it("shows the best bid and ask with what sits there, and the spread", () => {
    renderWith("dex-XLM", { source: "dex", code: "XLM" }, dex);
    expect(screen.getByText("Best bid")).toBeTruthy();
    expect(screen.getAllByText("$0.1080").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$0.1188").length).toBeGreaterThan(0);
    expect(screen.getByText("470,233 XLM")).toBeTruthy();
    expect(screen.getAllByText("9.09%").length).toBeGreaterThan(0);
  });

  it("prices the header from the last trade, not the book", () => {
    renderWith("dex-XLM", { source: "dex", code: "XLM" }, dex);
    expect(screen.getAllByText("$2.3918").length).toBeGreaterThan(0);
    expect(screen.getByText(/−0\.04%/)).toBeTruthy();
  });

  it("names each trade by the side its taker took", () => {
    renderWith("dex-XLM", { source: "dex", code: "XLM" }, dex);
    expect(screen.getByText("Sold")).toBeTruthy();
    expect(screen.getByText("Bought")).toBeTruthy();
  });

  it("says a testnet book is not a market price", () => {
    renderWith("dex-XLM", { source: "dex", code: "XLM" }, dex);
    expect(
      screen.getByText(/anyone can post an offer at any price/),
    ).toBeTruthy();
  });

  it("says a book Horizon would not give, instead of an empty one", () => {
    renderWith(
      "dex-XLM",
      { source: "dex", code: "XLM" },
      {
        ...dex,
        bids: [],
        asks: [],
        trades: [],
        candles: [],
        reason: "Horizon could not be reached.",
      },
    );
    expect(screen.getByText("Horizon did not answer")).toBeTruthy();
    expect(screen.queryByText("Best bid")).toBeNull();
  });
});

describe("the swap on XLM/USDC", () => {
  it("is offered on the lumens pair and nowhere else", () => {
    renderWith("dex-XLM", { source: "dex", code: "XLM" }, dex);
    expect(screen.getByRole("heading", { name: "Swap" })).toBeTruthy();
  });

  it("is not offered on an oracle's price", () => {
    renderWith("fx-EUR", { source: "fx", code: "EUR" }, oracle);
    expect(screen.queryByRole("heading", { name: "Swap" })).toBeNull();
  });
});

describe("an oracle market", () => {
  it("shows the latest price, the change, and how far back the feed holds", () => {
    renderWith("fx-EUR", { source: "fx", code: "EUR" }, oracle);
    expect(screen.getAllByText("$1.0820").length).toBeGreaterThan(0);
    expect(screen.getByText(/▼ −0\.32%/)).toBeTruthy();
    expect(
      screen.getByText("over the 21 hours the oracle still holds"),
    ).toBeTruthy();
  });

  it("offers the chart's figures as a table", () => {
    renderWith("fx-EUR", { source: "fx", code: "EUR" }, oracle);
    expect(screen.getByText("Show as a table")).toBeTruthy();
    expect(screen.getByRole("slider")).toBeTruthy();
  });
});

it("refuses an address it did not write, without asking the server", () => {
  renderWithTRPC(<MarketDetailScreen slug="dex-../../x" />, {
    queryClient: createTestQueryClient(),
  });
  expect(screen.getByText("No such market")).toBeTruthy();
});
