import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { DOCS, hrefOf, neighbours, REPO } from "@/features/docs/catalog";
import type { RenderedPage } from "@/server/docs/load";
import { DocsToc } from "./DocsToc";

/** One docs page: breadcrumb, title, body, previous/next, and its contents. */
export function DocArticle({ rendered }: { rendered: RenderedPage }) {
  const { page, html, toc, files } = rendered;
  const group = DOCS.find((g) => g.pages.includes(page));
  const { previous, next } = neighbours(page.slug);
  return (
    <div className="grid min-w-0 gap-10 xl:grid-cols-[minmax(0,1fr)_14rem]">
      <article className="min-w-0">
        <p className="text-[13px] text-[#18161B]/60">{group?.title}</p>
        <h1 className="mt-2 text-[clamp(2rem,4vw,2.75rem)] leading-[1.05] font-light tracking-[-0.03em]">
          {page.title}
        </h1>
        <p className="mt-3 max-w-2xl text-[16px] leading-relaxed text-[#18161B]/70">
          {page.summary}
        </p>
        <div
          className="docs-prose mt-10"
          // Our own markdown from this repository, rendered at build time.
          // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted, first-party content
          dangerouslySetInnerHTML={{ __html: html }}
        />
        <div className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-[#18161B]/10 pt-5 text-[13px] text-[#18161B]/60">
          <span>
            Source:{" "}
            {files.map((f, i) => (
              <span key={f}>
                {i > 0 ? ", " : null}
                <a
                  className="underline-offset-2 hover:underline"
                  href={`${REPO}/blob/main/${f}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {f}
                </a>
              </span>
            ))}
          </span>
        </div>
        <nav
          aria-label="Previous and next"
          className="mt-6 grid gap-3 sm:grid-cols-2"
        >
          {previous ? (
            <Link
              href={hrefOf(previous.slug)}
              className="group grid gap-1 rounded-2xl border border-[#18161B]/10 p-4 transition-colors hover:border-[#18161B]/30"
            >
              <span className="flex items-center gap-1 text-[12px] text-[#18161B]/55">
                <ArrowLeft className="size-3" aria-hidden="true" /> Previous
              </span>
              <span className="text-[15px] font-medium">{previous.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link
              href={hrefOf(next.slug)}
              className="group grid gap-1 rounded-2xl border border-[#18161B]/10 p-4 text-right transition-colors hover:border-[#18161B]/30"
            >
              <span className="flex items-center justify-end gap-1 text-[12px] text-[#18161B]/55">
                Next <ArrowRight className="size-3" aria-hidden="true" />
              </span>
              <span className="text-[15px] font-medium">{next.title}</span>
            </Link>
          ) : null}
        </nav>
      </article>
      <aside className="hidden xl:block">
        <div className="sticky top-24 max-h-[calc(100svh-7rem)] overflow-y-auto">
          <DocsToc toc={toc} />
        </div>
      </aside>
    </div>
  );
}
