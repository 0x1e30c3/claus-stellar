import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Marked, type Tokens } from "marked";
import { createHighlighter, type Highlighter } from "shiki";
import { isDiagram, renderDiagram } from "@/features/docs/diagrams";
import {
  ALL_PAGES,
  type DocPage,
  hrefOf,
  LINKS,
  REPO,
} from "../../features/docs/catalog";
import {
  plainText,
  resolveRelative,
  splitSections,
  uniqueSlugger,
} from "../../features/docs/markdown";

// Reads each docs page from its source files and renders it to HTML at build
// time (every docs route is static), with heading anchors, a table of
// contents, highlighted code and links rewritten to the docs site. The
// markdown is ours (this repository's own files), which is what makes
// rendering it as HTML acceptable; nothing a user wrote passes through here.

/** The repository root: `next build` and vitest both run from web/. */
const ROOT = path.resolve(process.cwd(), "..");

export type TocEntry = { id: string; text: string; depth: 2 | 3 };
export type RenderedPage = {
  page: DocPage;
  html: string;
  toc: TocEntry[];
  /** Per heading, its words, for search. */
  chunks: { id: string | null; heading: string; text: string }[];
  /** Source files, for "edit on GitHub". */
  files: string[];
};

type Piece = { file: string; markdown: string };

/** The markdown a page is made of, in order, each piece knowing its file. */
export function piecesOf(page: DocPage): Piece[] {
  const out: Piece[] = [];
  for (const src of page.sources) {
    const raw = readFileSync(path.join(ROOT, src.file), "utf8");
    const split = splitSections(raw);
    if (src.preamble && split.preamble)
      out.push({ file: src.file, markdown: split.preamble });
    const wanted = src.sections ?? [];
    const chosen = wanted.includes("*")
      ? split.sections
      : wanted.map((h) => {
          const s = split.sections.find((x) => x.heading === h);
          if (!s) throw new Error(`${src.file} has no "## ${h}"`);
          return s;
        });
    for (const s of chosen)
      out.push({ file: src.file, markdown: `## ${s.heading}\n\n${s.body}` });
  }
  return out;
}

let highlighter: Promise<Highlighter> | null = null;
const LANGS = ["ts", "js", "json", "sh", "html", "rust", "toml", "yaml"];
function shiki() {
  highlighter ??= createHighlighter({ themes: ["github-light"], langs: LANGS });
  return highlighter;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Every heading anchor on every page, so `#anchor` links can find their page. */
let anchorIndex: Map<string, string> | null = null;
function anchors(): Map<string, string> {
  if (anchorIndex) return anchorIndex;
  const map = new Map<string, string>();
  for (const page of ALL_PAGES) {
    const slug = uniqueSlugger();
    for (const piece of piecesOf(page))
      for (const line of piece.markdown.split("\n")) {
        const m = /^(#{2,4}) (.+)$/.exec(line);
        if (m) {
          const id = slug(m[2]);
          if (!map.has(id)) map.set(id, hrefOf(page.slug));
        }
      }
  }
  anchorIndex = map;
  return map;
}

/** Where a link written in `file` should go on the docs site. */
export function rewriteHref(href: string, file: string, page: DocPage): string {
  if (/^(https?:|mailto:)/.test(href) || href.startsWith("/")) return href;
  if (href.startsWith("#")) {
    const at = anchors().get(href.slice(1));
    return at && at !== hrefOf(page.slug) ? `${at}${href}` : href;
  }
  const [target, hash = ""] = href.split("#");
  const resolved = resolveRelative(file, target);
  const mapped = LINKS[resolved];
  if (mapped) return hash ? `${mapped}#${hash}` : mapped;
  return `${REPO}/blob/main/${resolved}${hash ? `#${hash}` : ""}`;
}

const cache = new Map<string, Promise<RenderedPage>>();

export function renderPage(page: DocPage): Promise<RenderedPage> {
  let hit = cache.get(page.slug);
  if (!hit) {
    hit = render(page);
    cache.set(page.slug, hit);
  }
  return hit;
}

async function render(page: DocPage): Promise<RenderedPage> {
  const hl = await shiki();
  const slug = uniqueSlugger();
  const toc: TocEntry[] = [];
  const chunks: RenderedPage["chunks"] = [];
  const pieces = piecesOf(page);
  let html = "";

  for (const piece of pieces) {
    const marked = new Marked({ gfm: true });
    marked.use({
      renderer: {
        heading({ tokens, depth, text }: Tokens.Heading) {
          const inner = this.parser.parseInline(tokens);
          const id = slug(text);
          if (depth === 2 || depth === 3)
            toc.push({ id, text: plainText(text), depth });
          return `<h${depth} id="${id}"><a class="docs-anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>`;
        },
        code({ text, lang }: Tokens.Code) {
          const language = (lang ?? "").split(/\s/)[0];
          if (isDiagram(language)) {
            try {
              return renderDiagram(language, text);
            } catch (e) {
              // A diagram that cannot be read fails the build, with where.
              throw new Error(
                `${piece.file}: ${language} diagram: ${(e as Error).message}`,
              );
            }
          }
          const known = LANGS.includes(language) ? language : null;
          const body = known
            ? hl.codeToHtml(text, { lang: known, theme: "github-light" })
            : `<pre class="shiki"><code>${escapeHtml(text)}</code></pre>`;
          return `<div class="docs-code" data-lang="${known ?? "text"}">${body}</div>`;
        },
        link({ href, tokens, title }: Tokens.Link) {
          const to = rewriteHref(href, piece.file, page);
          const external = /^https?:/.test(to);
          const t = title ? ` title="${escapeHtml(title)}"` : "";
          const ext = external
            ? ' target="_blank" rel="noopener noreferrer"'
            : "";
          return `<a href="${escapeHtml(to)}"${t}${ext}>${this.parser.parseInline(tokens)}</a>`;
        },
        blockquote({ tokens }: Tokens.Blockquote) {
          const inner = this.parser.parse(tokens);
          const m = /^<p>\[!(NOTE|TIP|WARNING)\]\s*/.exec(inner);
          if (!m) return `<blockquote>${inner}</blockquote>`;
          const kind = m[1].toLowerCase();
          const title = { note: "Note", tip: "Tip", warning: "Warning" }[
            kind as "note" | "tip" | "warning"
          ];
          return `<div class="docs-callout" data-kind="${kind}" role="note"><p class="docs-callout-t">${title}</p><p>${inner.slice(m[0].length)}</div>`;
        },
        table(token: Tokens.Table) {
          const head = token.header
            .map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`)
            .join("");
          const rows = token.rows
            .map(
              (r) =>
                `<tr>${r.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`,
            )
            .join("");
          const blankHead = token.header.every((c) => !c.text.trim());
          return `<div class="docs-table"><table>${blankHead ? "" : `<thead><tr>${head}</tr></thead>`}<tbody>${rows}</tbody></table></div>`;
        },
      },
    });
    html += await marked.parse(piece.markdown);

    // Search chunks: one per heading, with the words under it.
    let current: { id: string | null; heading: string; lines: string[] } = {
      id: null,
      heading: page.title,
      lines: [],
    };
    // Same rule as the table of contents: h2 and h3, outside code.
    const seenBefore = toc.length - countHeadings(piece.markdown);
    let k = 0;
    let inFence = false;
    for (const line of piece.markdown.split("\n")) {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      const m = inFence ? null : /^#{2,3} (.+)$/.exec(line);
      if (m) {
        chunks.push({
          id: current.id,
          heading: current.heading,
          text: plainText(current.lines.join("\n")),
        });
        const entry = toc[seenBefore + k];
        current = {
          id: entry?.id ?? null,
          heading: plainText(m[1]),
          lines: [],
        };
        k++;
      } else current.lines.push(line);
    }
    chunks.push({
      id: current.id,
      heading: current.heading,
      text: plainText(current.lines.join("\n")),
    });
  }

  return {
    page,
    html,
    toc,
    chunks: chunks.filter((c) => c.text),
    files: [...new Set(page.sources.map((s) => s.file))],
  };
}

/** h2 and h3 outside code, which is what the renderer puts in the toc. */
function countHeadings(md: string): number {
  let inFence = false;
  let n = 0;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    else if (!inFence && /^#{2,3} /.test(line)) n++;
  }
  return n;
}
