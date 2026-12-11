"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** "On this page", with the heading in view marked. */
export function DocsToc({
  toc,
}: {
  toc: { id: string; text: string; depth: 2 | 3 }[];
}) {
  const [current, setCurrent] = useState<string | null>(toc[0]?.id ?? null);
  useEffect(() => {
    const headings = toc
      .map((t) => document.getElementById(t.id))
      .filter((h): h is HTMLElement => h !== null);
    if (headings.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setCurrent(visible[0].target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    for (const h of headings) observer.observe(h);
    return () => observer.disconnect();
  }, [toc]);

  if (toc.length < 2) return null;
  return (
    <nav aria-label="On this page" className="grid gap-2 text-[13px]">
      <p className="text-[11px] font-medium tracking-[0.14em] text-[#18161B]/55 uppercase">
        On this page
      </p>
      <ul className="grid gap-1.5 border-l border-[#18161B]/10">
        {toc.map((t) => (
          <li key={t.id}>
            <a
              href={`#${t.id}`}
              className={cn(
                "-ml-px block border-l py-0.5 transition-colors",
                t.depth === 3 ? "pl-6" : "pl-3",
                current === t.id
                  ? "border-[#18161B] text-[#18161B]"
                  : "border-transparent text-[#18161B]/60 hover:text-[#18161B]",
              )}
            >
              {t.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
