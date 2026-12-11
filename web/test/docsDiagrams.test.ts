import { describe, expect, it } from "vitest";
import {
  parseSequence,
  renderDiagram,
  splitDiagram,
} from "../src/features/docs/diagrams";

// The docs draw their diagrams from text at build time. A diagram is a claim
// like any sentence, so the figures in a split come from the split engine,
// and anything that cannot be read fails rather than drawing something else.

describe("split diagrams", () => {
  it("are the engine's own figures, adding up to what came in", () => {
    const { amount, allocations } = splitDiagram(
      "amount: 48.99\nTax | tax_reserve | 12.5%\nEmergency | pos:emergency | 15%\nPlatform fee | platform_fee | 0.30",
    );
    expect(amount).toBe(4899n);
    expect(allocations.reduce((s, a) => s + a.amountMinor, 0n)).toBe(4899n);
    expect(allocations.map((a) => [a.target, a.amountMinor])).toEqual([
      ["tax_reserve", 612n],
      ["pos:emergency", 735n],
      ["platform_fee", 30n],
      ["merchant_payable", 3522n],
    ]);
  });

  it("refuses a rule it cannot read", () => {
    expect(() => splitDiagram("amount: 10\nTax | tax_reserve | ten")).toThrow(
      /10%/,
    );
    expect(() => splitDiagram("Tax | tax_reserve | 10%")).toThrow(/amount/);
  });

  it("prints the amounts in cents, never a float", () => {
    const html = renderDiagram(
      "split",
      "amount: 0.10\nA | tax_reserve | 33.33%",
    );
    expect(html).toContain("0.03");
    expect(html).toContain("0.07");
    expect(html).not.toMatch(/0\.0333/);
  });
});

describe("sequence diagrams", () => {
  it("reads calls, replies and notes against the named actors", () => {
    const seq = parseSequence(
      "actors: A, B, C\nA -> B: ask\nB --> A: answer\nnote C: think\nnote A..C: wide",
    );
    expect(seq.actors).toEqual(["A", "B", "C"]);
    expect(seq.messages).toEqual([
      { kind: "call", from: 0, to: 1, text: "ask" },
      { kind: "reply", from: 1, to: 0, text: "answer" },
      { kind: "note", from: 2, to: 2, text: "think" },
      { kind: "note", from: 0, to: 2, text: "wide" },
    ]);
  });

  it("refuses an actor that was never named", () => {
    expect(() => parseSequence("actors: A, B\nA -> Z: hello")).toThrow(/"Z"/);
  });

  it("escapes what it is given", () => {
    const svg = renderDiagram("sequence", "actors: A, B\nA -> B: <script>");
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
  });
});

describe("flows and cards", () => {
  it("number the steps and keep inline code", () => {
    const html = renderDiagram("flow", "One :: uses `pay`\nTwo");
    expect(html).toContain('data-steps="2"');
    expect(html).toContain("<code>pay</code>");
  });

  it("only link inside the site", () => {
    expect(() =>
      renderDiagram("cards", "Out | text | https://example.com"),
    ).toThrow();
  });
});
