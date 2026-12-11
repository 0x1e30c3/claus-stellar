import { ALL_PAGES, DOCS, hrefOf } from "@/features/docs/catalog";
import { renderPage } from "@/server/docs/load";

// The search index, built once at build time and served as a static file.
export const dynamic = "force-static";

export async function GET() {
  const entries = [];
  for (const page of ALL_PAGES) {
    const group = DOCS.find((g) => g.pages.includes(page))?.title ?? "";
    const { chunks } = await renderPage(page);
    entries.push({
      href: hrefOf(page.slug),
      page: page.title,
      group,
      heading: page.title,
      text: page.summary,
    });
    for (const c of chunks)
      entries.push({
        href: c.id ? `${hrefOf(page.slug)}#${c.id}` : hrefOf(page.slug),
        page: page.title,
        group,
        heading: c.heading,
        text: c.text.slice(0, 600),
      });
  }
  return Response.json(entries);
}
