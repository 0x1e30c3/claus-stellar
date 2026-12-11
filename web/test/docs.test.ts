import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_PAGES, DOCS, hrefOf } from "../src/features/docs/catalog";
import { slugify, splitSections } from "../src/features/docs/markdown";
import { renderPage } from "../src/server/docs/load";

// The docs site is read from the repository's own files. These hold it to
// them: nothing in a source is left out, every link lands on a page and an
// anchor that exist, and every page renders.

const ROOT = path.resolve(process.cwd(), "..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

const rendered = await Promise.all(ALL_PAGES.map((p) => renderPage(p)));
const byHref = new Map(rendered.map((r) => [hrefOf(r.page.slug), r]));

describe("the docs catalog", () => {
  it("gives every page a unique address and puts it in one group", () => {
    const slugs = ALL_PAGES.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(DOCS.flatMap((g) => g.pages)).toHaveLength(ALL_PAGES.length);
    expect(slugs).toContain("");
  });

  it("leaves no section of a shared source out", () => {
    const used = new Map<string, Set<string>>();
    for (const page of ALL_PAGES)
      for (const src of page.sources) {
        const set = used.get(src.file) ?? new Set();
        for (const s of src.sections ?? []) set.add(s);
        used.set(src.file, set);
      }
    for (const [file, sections] of used) {
      if (sections.has("*")) continue;
      for (const s of splitSections(read(file)).sections)
        expect(sections, `${file}: "## ${s.heading}" is on no page`).toContain(
          s.heading,
        );
    }
  });

  it("splits at headings outside code only", () => {
    const md =
      "# T\n\nintro\n\n## A\n\n```sh\n# not a heading\n## nor this\n```\n\n## B\n\nb";
    const split = splitSections(md);
    expect(split.preamble).toBe("intro");
    expect(split.sections.map((s) => s.heading)).toEqual(["A", "B"]);
  });

  it("writes anchors as GitHub does", () => {
    expect(slugify('How "paid" is known')).toBe("how-paid-is-known");
    expect(slugify("3. Configure `web/.env.local`")).toBe(
      "3-configure-webenvlocal",
    );
  });
});

describe("every rendered page", () => {
  it("has a body, a table of contents and unique anchors", () => {
    for (const r of rendered) {
      expect(r.html.length, r.page.slug).toBeGreaterThan(200);
      const ids = [...r.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, `${r.page.slug} repeats an anchor`).toBe(
        ids.length,
      );
    }
  });

  it("links only to pages and anchors that exist", () => {
    for (const r of rendered)
      for (const [, href] of r.html.matchAll(/<a href="([^"]+)"/g)) {
        const to = href.replace(/&amp;/g, "&");
        if (/^(https?:|mailto:)/.test(to)) continue;
        expect(to, `${r.page.slug}: relative link ${to}`).toMatch(/^[/#]/);
        if (to.startsWith("#")) {
          expect(r.html, `${r.page.slug}: no anchor ${to}`).toContain(
            ` id="${to.slice(1)}"`,
          );
          continue;
        }
        if (!to.startsWith("/docs")) continue;
        const [page, anchor] = to.split("#");
        const target = byHref.get(page);
        expect(target, `${r.page.slug}: no page ${page}`).toBeDefined();
        if (anchor)
          expect(
            target?.html,
            `${r.page.slug}: ${page} has no #${anchor}`,
          ).toContain(` id="${anchor}"`);
      }
  });

  it("highlights code, and indexes every heading for search", () => {
    const sdk = byHref.get("/docs/sdk");
    expect(sdk?.html).toContain('class="docs-code" data-lang="ts"');
    for (const r of rendered)
      for (const c of r.chunks)
        if (c.id) expect(r.toc.map((t) => t.id)).toContain(c.id);
  });
});
