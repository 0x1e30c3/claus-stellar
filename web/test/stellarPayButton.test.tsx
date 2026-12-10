// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The payer's whole path through the USDC button against stubbed edges:
// the wallet (connect, sign, hash) and the network (fetch). What is under
// test is the order of the steps, what is sent where, and what the payer is
// told — including a ledger that has not closed by the time submit answers.

const rail = vi.hoisted(() => ({
  data: { enabled: true, network: "testnet" } as unknown,
}));
vi.mock("../src/trpc/react", () => ({
  trpc: { stellar: { rail: { useQuery: () => ({ data: rail.data }) } } },
}));

const wallet = vi.hoisted(() => ({
  connectWallet: vi.fn(async () => "GPAYER"),
  signXdr: vi.fn(async () => "SIGNED"),
  txHash: vi.fn(async () => "ab".repeat(32)),
}));
vi.mock("../src/features/payments/stellar/wallet", () => wallet);

const { StellarPayButton } = await import(
  "../src/features/payments/stellar/StellarPayButton"
);

const calls: { url: string; body: unknown }[] = [];
let replies: { status: number; body: unknown }[] = [];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  calls.length = 0;
  rail.data = { enabled: true, network: "testnet" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const reply = replies.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const order = {
  paymentId: "pay_1",
  xdr: "UNSIGNED",
  network: "testnet" as const,
};

describe("StellarPayButton", () => {
  it("says so, with no button, for a merchant who does not take payments yet", () => {
    // USDC is the only rail: an empty space where the button was would be a
    // dead end with no reason given.
    rail.data = { enabled: false, network: null };
    render(<StellarPayButton username="shop" start={async () => order} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/@shop does not take payments yet/)).toBeTruthy();
  });

  it("connects, starts for that address, signs what the server built, and submits it", async () => {
    replies = [{ status: 200, body: { paymentId: "pay_1", recorded: true } }];
    const start = vi.fn(async () => order);
    const onPaid = vi.fn();
    render(
      <StellarPayButton
        username="shop"
        start={start}
        onPaid={onPaid}
        label="Pay $25.00 in USDC"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pay $25.00 in USDC" }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith("ab".repeat(32)));

    expect(start).toHaveBeenCalledWith("GPAYER");
    expect(wallet.signXdr).toHaveBeenCalledWith(
      "testnet",
      "UNSIGNED",
      "GPAYER",
    );
    expect(calls).toEqual([
      {
        url: "/api/payments/stellar/submit",
        body: { paymentId: "pay_1", signedXdr: "SIGNED" },
      },
    ]);
    const link = screen.getByRole("link", { name: "See it on Stellar" });
    expect(link.getAttribute("href")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${"ab".repeat(32)}`,
    );
  });

  it("asks again by hash while the ledger has not closed", async () => {
    replies = [
      {
        status: 202,
        body: { error: { code: "pending", message: "Not yet." } },
      },
      {
        status: 202,
        body: { error: { code: "pending", message: "Not yet." } },
      },
      { status: 200, body: { paymentId: "pay_1", recorded: true } },
    ];
    const onPaid = vi.fn();
    render(
      <StellarPayButton
        username="shop"
        start={async () => order}
        onPaid={onPaid}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pay with USDC" }));
    for (let i = 0; i < 3 && !onPaid.mock.calls.length; i++) {
      await waitFor(() => expect(calls.length).toBeGreaterThan(i));
      await vi.advanceTimersByTimeAsync(3000);
    }
    await waitFor(() => expect(onPaid).toHaveBeenCalled());
    expect(calls.map((c) => c.url)).toEqual([
      "/api/payments/stellar/submit",
      "/api/payments/stellar/confirm",
      "/api/payments/stellar/confirm",
    ]);
    expect(calls[1].body).toEqual({
      paymentId: "pay_1",
      txHash: "ab".repeat(32),
    });
  });

  it("says the server's sentence when the payer cannot pay yet", async () => {
    const start = vi.fn(async () => {
      throw new Error(
        "That account cannot hold USDC yet. Add a USDC trustline in the wallet first.",
      );
    });
    render(<StellarPayButton username="shop" start={start} />);
    fireEvent.click(screen.getByRole("button", { name: "Pay with USDC" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/trustline/);
    expect(wallet.signXdr).not.toHaveBeenCalled();
    // The button is usable again.
    expect(screen.getByRole("button", { name: "Pay with USDC" })).toBeTruthy();
  });
});
