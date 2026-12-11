// Diagrams for the docs, written as text in the markdown and drawn at build
// time. Pure: a fence's body in, HTML or SVG out, no DOM and no library in
// the browser. The text stays in the .md file, so it is searchable, diffable
// and reviewed like any other sentence.
//
//   ```flow       one step per line: `Title :: what happens`
//   ```sequence   `actors: A, B, C`, then `A -> B: call`, `B --> A: reply`,
//                 `note B: text`
//   ```split      `amount: 100.00`, then `Name | target | 10%` or `| 2.50`.
//                 The figures come from the split engine itself.
//   ```cards      one card per line: `Title | text | /docs/page`

import { evaluateSplit, type SplitRule } from "../split/evaluate";

export const DIAGRAM_LANGS = ["flow", "sequence", "split", "cards"] as const;
export type DiagramLang = (typeof DIAGRAM_LANGS)[number];

export const isDiagram = (lang: string): lang is DiagramLang =>
  (DIAGRAM_LANGS as readonly string[]).includes(lang);

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Escaped text with `code` and **bold** kept: all a diagram label needs. */
function inline(s: string): string {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

const lines = (src: string) =>
  src
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

export function renderDiagram(lang: DiagramLang, src: string): string {
  switch (lang) {
    case "flow":
      return flow(src);
    case "sequence":
      return sequence(src);
    case "split":
      return split(src);
    case "cards":
      return cards(src);
  }
}

// ── flow ────────────────────────────────────────────────────────────────

function flow(src: string): string {
  const steps = lines(src).map((l) => {
    const [title, detail = ""] = l.split("::").map((s) => s.trim());
    return { title, detail };
  });
  if (!steps.length) throw new Error("A flow needs at least one step.");
  const items = steps
    .map(
      (s, i) =>
        `<li><span class="docs-flow-n">${i + 1}</span><span class="docs-flow-t">${inline(s.title)}</span>${s.detail ? `<span class="docs-flow-d">${inline(s.detail)}</span>` : ""}</li>`,
    )
    .join("");
  return `<ol class="docs-flow" data-steps="${steps.length}">${items}</ol>`;
}

// ── sequence ────────────────────────────────────────────────────────────

type Message =
  | { kind: "call" | "reply"; from: number; to: number; text: string }
  | { kind: "note"; from: number; to: number; text: string };

export function parseSequence(src: string): {
  actors: string[];
  messages: Message[];
} {
  const all = lines(src);
  const head = /^actors:\s*(.+)$/i.exec(all[0] ?? "");
  if (!head) throw new Error("A sequence starts with `actors: A, B, ...`.");
  const actors = head[1].split(",").map((a) => a.trim());
  const at = (name: string) => {
    const i = actors.indexOf(name.trim());
    if (i < 0) throw new Error(`"${name.trim()}" is not one of the actors.`);
    return i;
  };
  const messages: Message[] = all.slice(1).map((l) => {
    const note = /^note\s+([^:]+?)(?:\.\.([^:]+))?:\s*(.+)$/i.exec(l);
    if (note) {
      const a = at(note[1]);
      const b = note[2] ? at(note[2]) : a;
      return {
        kind: "note",
        from: Math.min(a, b),
        to: Math.max(a, b),
        text: note[3],
      };
    }
    const m = /^(.+?)\s*(-->|->)\s*(.+?):\s*(.+)$/.exec(l);
    if (!m) throw new Error(`Cannot read sequence line: ${l}`);
    return {
      kind: m[2] === "-->" ? "reply" : "call",
      from: at(m[1]),
      to: at(m[3]),
      text: m[4],
    };
  });
  return { actors, messages };
}

// Geometry, in SVG units. Text is not measured (there is no font here), so a
// column is sized from the longest label that crosses it at ~6.6 per char.
const CHAR = 6.6;
const ROW = 46;
const HEAD = 40;

function sequence(src: string): string {
  const { actors, messages } = parseSequence(src);
  const longest = Math.max(
    ...actors.map((a) => a.length * 7.4 + 36),
    ...messages
      .filter((m) => m.kind !== "note" && m.from !== m.to)
      .map((m) => (m.text.length * CHAR + 28) / Math.abs(m.to - m.from)),
  );
  const col = Math.round(Math.min(Math.max(longest, 130), 260));
  const pad = 12;
  const x = (i: number) => pad + col / 2 + i * col;
  const width = pad * 2 + col * actors.length;
  const top = HEAD + 18;
  const height = top + messages.length * ROW + HEAD + 12;
  const bottom = height - HEAD - 4;

  const box = (name: string, i: number, y: number) => {
    const w = Math.min(col - 16, name.length * 7.4 + 28);
    return `<rect class="seq-actor" x="${x(i) - w / 2}" y="${y}" width="${w}" height="${HEAD - 8}" rx="8"/><text class="seq-actor-t" x="${x(i)}" y="${y + (HEAD - 8) / 2 + 4.5}">${escapeHtml(name)}</text>`;
  };

  const parts: string[] = [];
  actors.forEach((a, i) => {
    parts.push(
      `<line class="seq-life" x1="${x(i)}" y1="${HEAD - 4}" x2="${x(i)}" y2="${bottom}"/>`,
    );
    parts.push(box(a, i, 4), box(a, i, bottom));
  });
  messages.forEach((m, k) => {
    const y = top + k * ROW + ROW / 2;
    if (m.kind === "note") {
      // As wide as its text needs, and at least the columns it spans.
      const mid = (x(m.from) + x(m.to)) / 2;
      const half = Math.max(
        (x(m.to) - x(m.from) + col - 20) / 2,
        (m.text.length * CHAR + 24) / 2,
      );
      const left = Math.max(2, mid - half);
      const right = Math.min(width - 2, mid + half);
      parts.push(
        `<rect class="seq-note" x="${left}" y="${y - 15}" width="${right - left}" height="28" rx="6"/><text class="seq-note-t" x="${(left + right) / 2}" y="${y + 3.5}">${escapeHtml(m.text)}</text>`,
      );
      return;
    }
    const cls = m.kind === "reply" ? "seq-msg seq-reply" : "seq-msg";
    if (m.from === m.to) {
      const x0 = x(m.from);
      parts.push(
        `<path class="${cls}" d="M${x0} ${y - 6} h28 v14 h-26" marker-end="url(#seq-head)"/><text class="seq-label" text-anchor="start" x="${x0 + 34}" y="${y + 4}">${escapeHtml(m.text)}</text>`,
      );
      return;
    }
    const dir = m.to > m.from ? 1 : -1;
    const x1 = x(m.from) + dir * 4;
    const x2 = x(m.to) - dir * 6;
    parts.push(
      `<line class="${cls}" x1="${x1}" y1="${y + 6}" x2="${x2}" y2="${y + 6}" marker-end="url(#seq-head)"/><text class="seq-label" x="${(x(m.from) + x(m.to)) / 2}" y="${y}">${escapeHtml(m.text)}</text>`,
    );
  });

  const label = `Sequence: ${actors.join(", ")}`;
  return `<figure class="docs-seq"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(label)}"><defs><marker id="seq-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="seq-arrow"/></marker></defs>${parts.join("")}</svg><figcaption class="docs-seq-hint">Scroll sideways to see all of it →</figcaption></figure>`;
}

// ── split ───────────────────────────────────────────────────────────────

/** "10%" → basis points, "2.50" → cents. Nothing else is a rule. */
function ruleValue(v: string): Pick<SplitRule, "kind" | "value"> {
  const pct = /^(\d+(?:\.\d{1,2})?)%$/.exec(v);
  if (pct) {
    const [w, f = ""] = pct[1].split(".");
    return {
      kind: "percent",
      value: BigInt(w) * 100n + BigInt(f.padEnd(2, "0") || "0"),
    };
  }
  const fixed = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v);
  if (fixed)
    return {
      kind: "fixed",
      value:
        BigInt(fixed[1]) * 100n +
        BigInt((fixed[2] ?? "").padEnd(2, "0") || "0"),
    };
  throw new Error(`A split rule is "10%" or "2.50", not "${v}".`);
}

const usd = (minor: bigint) => {
  const whole = (minor / 100n).toLocaleString("en-US");
  return `${whole}.${(minor % 100n).toString().padStart(2, "0")}`;
};

export function splitDiagram(src: string) {
  const all = lines(src);
  const head = /^amount:\s*(\d+)(?:\.(\d{1,2}))?$/i.exec(all[0] ?? "");
  if (!head) throw new Error("A split starts with `amount: 100.00`.");
  const amount =
    BigInt(head[1]) * 100n + BigInt((head[2] ?? "").padEnd(2, "0") || "0");
  const rules: SplitRule[] = all.slice(1).map((l, i) => {
    const [name, target, value] = l.split("|").map((s) => s.trim());
    if (!name || !target || !value)
      throw new Error(`A split rule is "Name | target | 10%": ${l}`);
    return { id: `r${i}`, name, target, priority: i, ...ruleValue(value) };
  });
  const allocations = evaluateSplit(amount, rules).filter(
    (a) => a.amountMinor > 0n,
  );
  return { amount, rules, allocations };
}

function split(src: string): string {
  const { amount, rules, allocations } = splitDiagram(src);
  const ask = (id: string | null) => {
    const r = rules.find((x) => x.id === id);
    if (!r) return "the rest";
    return r.kind === "percent"
      ? `${Number(r.value) / 100}%`
      : `${usd(r.value)} fixed`;
  };
  const share = (m: bigint) =>
    amount === 0n ? 0 : Number((m * 10_000n) / amount) / 100;
  const bar = allocations
    .map(
      (a, i) =>
        `<span class="docs-split-seg" data-i="${a.ruleId === null ? "rest" : i}" style="flex-grow:${share(a.amountMinor)}" title="${escapeHtml(a.name)}"></span>`,
    )
    .join("");
  const legend = allocations
    .map(
      (a, i) =>
        `<li><span class="docs-split-dot" data-i="${a.ruleId === null ? "rest" : i}"></span><span class="docs-split-name">${escapeHtml(a.name)} <code>${escapeHtml(a.target)}</code></span><span class="docs-split-rule">${ask(a.ruleId)}</span><span class="docs-split-amt">${usd(a.amountMinor)}</span></li>`,
    )
    .join("");
  const total = allocations.reduce((s, a) => s + a.amountMinor, 0n);
  return `<figure class="docs-split"><div class="docs-split-in"><span>Payment in</span><strong>${usd(amount)} USDC</strong></div><div class="docs-split-bar">${bar}</div><ul>${legend}</ul><figcaption>Worked out by the split engine (<code>evaluateSplit</code>) when these docs were built: the parts add up to ${usd(total)}, exactly what came in.</figcaption></figure>`;
}

// ── cards ───────────────────────────────────────────────────────────────

function cards(src: string): string {
  const items = lines(src).map((l) => {
    const [title, text, href] = l.split("|").map((s) => s.trim());
    if (!title || !href?.startsWith("/"))
      throw new Error(`A card is "Title | text | /docs/page": ${l}`);
    return `<a href="${escapeHtml(href)}" class="docs-card"><span class="docs-card-t">${inline(title)}</span><span class="docs-card-d">${inline(text ?? "")}</span><span class="docs-card-go" aria-hidden="true">→</span></a>`;
  });
  return `<div class="docs-cards">${items.join("")}</div>`;
}
