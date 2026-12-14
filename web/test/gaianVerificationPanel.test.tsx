// @vitest-environment happy-dom
import { screen } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { GaianVerification } from "../src/components/dashboard/screens/GaianVerification";
import type { Verification } from "../src/server/modules/gaian/gaian.service";
import { trpc } from "../src/trpc/react";
import { createTestQueryClient, renderWithTRPC } from "./renderWithTRPC";

// The Settings section says where the owner stands with Gaian in words, and
// offers the one action that moves it: verifying on Gaian's own page.

function renderWith(v: Verification) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    getQueryKey(trpc.gaian.verification, undefined, "query"),
    v,
  );
  return renderWithTRPC(<GaianVerification />, { queryClient });
}

describe("Cash out through Gaian (Settings)", () => {
  it("says Claus never sees the documents", () => {
    renderWith({ available: true, sandbox: true, linked: false });
    expect(screen.getByText(/Claus never sees them/)).toBeTruthy();
    expect(screen.getByText(/Gaian's sandbox/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Verify with Gaian" }),
    ).toBeTruthy();
  });

  it("lists each country in words, ready ones first", () => {
    renderWith({
      available: true,
      sandbox: true,
      linked: true,
      stale: null,
      checkedAt: "2026-12-14T10:00:00.000Z",
      markets: [
        {
          country: "VN",
          name: "Vietnam",
          status: "APPROVED",
          ready: true,
          words: "Verified. You can cash out here.",
        },
        {
          country: "BR",
          name: "Brazil",
          status: "PENDING",
          ready: false,
          words: "Gaian is checking your documents.",
        },
      ],
    });
    expect(screen.getByText("Verified. You can cash out here.")).toBeTruthy();
    expect(screen.getByText("Checking")).toBeTruthy();
    expect(screen.getByText(/the 2 countries Gaian pays out to/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue verification" }),
    ).toBeTruthy();
  });

  it("offers no button once every country is ready", () => {
    renderWith({
      available: true,
      sandbox: false,
      linked: true,
      stale: null,
      checkedAt: null,
      markets: [
        {
          country: "VN",
          name: "Vietnam",
          status: "APPROVED",
          ready: true,
          words: "Verified.",
        },
      ],
    });
    expect(screen.queryByRole("button", { name: /verif/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("says an old reading is old", () => {
    renderWith({
      available: true,
      sandbox: true,
      linked: true,
      stale: "Gaian is having trouble right now. Try again shortly.",
      checkedAt: "2026-12-14T10:00:00.000Z",
      markets: [],
    });
    expect(
      screen.getByText(/having trouble.*Showing what Gaian said/),
    ).toBeTruthy();
  });

  it("says when the deployment is not connected", () => {
    renderWith({
      available: false,
      reason: "Cash-out through Gaian is not set up on this deployment.",
    });
    expect(screen.getByText("Not connected")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
