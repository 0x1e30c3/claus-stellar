import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../src/app/manifest";
import { DASHBOARD_PATHS, isDashboardRoute } from "../src/lib/auth-routes";
import { PAPER } from "../src/lib/brand";

// What makes Claus installable, held to the files it points at. A manifest
// is read by the browser and by nothing in this repository, so an icon that
// was renamed or a colour that drifted from the dashboard fails silently on
// a phone; here it fails on every commit.

const root = resolve(__dirname, "..");
const m = manifest();
const css = readFileSync(resolve(root, "src/app/globals.css"), "utf8");
const offline = readFileSync(resolve(root, "public/offline.html"), "utf8");

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string) {
  const b = readFileSync(path);
  expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

describe("the manifest", () => {
  it("has what a browser asks for before it offers to install", () => {
    expect(m.name).toBe("Claus");
    expect(m.short_name).toBe("Claus");
    expect(m.display).toBe("standalone");
    expect(m.id).toBe("/");
    const sizes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(
      expect.arrayContaining([
        "192x192:any",
        "512x512:any",
        "512x512:maskable",
      ]),
    );
  });

  it("points at icons that exist, at the size it claims", () => {
    const icons = [
      ...(m.icons ?? []),
      ...(m.shortcuts ?? []).flatMap((s) => s.icons ?? []),
    ];
    for (const icon of icons) {
      const file = resolve(root, "public", icon.src.replace(/^\//, ""));
      expect(statSync(file).isFile()).toBe(true);
      const { w, h } = pngSize(file);
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
  });

  it("opens on a page that exists, and every shortcut does too", () => {
    expect(isDashboardRoute(m.start_url ?? "")).toBe(true);
    for (const s of m.shortcuts ?? []) {
      expect(DASHBOARD_PATHS).toContain(s.url);
    }
  });

  it("is painted the dashboard's own paper, so the splash does not flash", () => {
    const tokens = [...css.matchAll(/--dash-bg:\s*(#[0-9a-f]{6})/gi)].map((x) =>
      x[1].toLowerCase(),
    );
    expect(tokens).toEqual([PAPER.light, PAPER.dark]);
    expect(m.background_color).toBe(PAPER.light);
    expect(m.theme_color).toBe(PAPER.light);
  });
});

describe("the offline page", () => {
  it("brings nothing in from anywhere: the worker stores this file alone", () => {
    expect(offline).not.toMatch(/<link\b/i);
    expect(offline).not.toMatch(/<script[^>]+src=/i);
    expect(offline).not.toMatch(/(src|href)="(https?:)?\/\//i);
    expect(offline).not.toMatch(/url\(/i);
  });

  it("is the dashboard's colour in both modes", () => {
    expect(offline).toContain(`content="${PAPER.light}"`);
    expect(offline).toContain(`content="${PAPER.dark}"`);
    expect(offline).toContain(`--bg:${PAPER.light}`);
    expect(offline).toContain(`--bg:${PAPER.dark}`);
  });

  it("names a page that exists", () => {
    expect(offline).toContain("Transactions");
    expect(offline).not.toContain("History");
  });
});
