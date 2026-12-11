"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DOCS, hrefOf } from "@/features/docs/catalog";
import { cn } from "@/lib/utils";

/** The sidebar: every group and page, the current one marked. */
export function DocsNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Documentation" className="grid gap-7 text-[14px]">
      {DOCS.map((group) => (
        <div key={group.title} className="grid gap-1.5">
          <p className="px-3 text-[11px] font-medium tracking-[0.14em] text-[#18161B]/55 uppercase">
            {group.title}
          </p>
          <ul className="grid gap-0.5">
            {group.pages.map((page) => {
              const href = hrefOf(page.slug);
              const current = pathname === href;
              return (
                <li key={page.slug}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "block rounded-lg px-3 py-1.5 transition-colors",
                      current
                        ? "bg-[#18161B]/[0.06] font-medium text-[#18161B]"
                        : "text-[#18161B]/70 hover:bg-[#18161B]/[0.04] hover:text-[#18161B]",
                    )}
                  >
                    {page.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
