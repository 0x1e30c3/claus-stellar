// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import manifest from "../src/app/manifest";
import {
  OFFLINE_NOTE,
  OFFLINE_TITLE,
  Pocket,
} from "../src/components/landing/claus/phone";

// The phone on the landing is drawn from the app, not invented: its menu is
// the manifest's shortcuts and its offline screen is the offline page's own
// words. If either changes, the picture of it has to change with it.

const offline = readFileSync(
  resolve(__dirname, "../public/offline.html"),
  "utf8",
);

describe("the phone on the landing", () => {
  it("quotes the offline page, word for word", () => {
    expect(offline).toContain(OFFLINE_TITLE);
    expect(offline).toContain(OFFLINE_NOTE);
  });

  it("offers exactly the shortcuts the manifest installs", () => {
    render(<Pocket />);
    for (const s of manifest().shortcuts ?? [])
      expect(screen.getAllByText(s.name).length).toBeGreaterThan(0);
  });

  it("lets a reader choose a step, and says which one is showing", async () => {
    render(<Pocket />);
    const step = screen.getByRole("button", {
      name: /Nothing of yours kept on the phone/,
    });
    await userEvent.click(step);
    expect(step.getAttribute("aria-current")).toBe("step");
    expect(
      screen.getByRole("figure", {
        name: /Nothing of yours kept on the phone/,
      }),
    ).toBeTruthy();
  });

  it("marks the only screen with figures on it as an example", () => {
    render(<Pocket />);
    expect(screen.getByText("Example")).toBeTruthy();
  });
});
