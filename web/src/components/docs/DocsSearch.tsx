"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type SearchEntry = {
  href: string;
  page: string;
  group: string;
  heading: string;
  text: string;
};

/**
 * ⌘K / Ctrl+K search over every page and heading. The index is a static
 * file (/docs/search.json) fetched the first time the dialog opens, so no
 * page pays for it until someone searches.
 */
const OPEN = "claus:docs-search";

/** A button that opens the one search dialog; there may be several. */
export function DocsSearchButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN))}
      className="flex w-full items-center gap-2 rounded-full border border-[#18161B]/12 bg-white px-3.5 py-2 text-left text-[13px] text-[#18161B]/60 transition-colors hover:border-[#18161B]/25 sm:w-64"
    >
      <Search className="size-3.5" aria-hidden="true" />
      <span className="flex-1">Search the docs</span>
      <kbd className="hidden rounded border border-[#18161B]/15 px-1.5 font-mono text-[11px] sm:inline">
        ⌘K
      </kbd>
    </button>
  );
}

/** The dialog, mounted once: it owns ⌘K and answers every button. */
export function DocsSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const show = useCallback(() => setOpen(true), []);
  useEffect(() => {
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, [show]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    if (!index)
      fetch("/docs/search.json")
        .then((r) => r.json())
        .then(setIndex)
        .catch(() => setIndex([]));
  }, [open, index]);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!index || words.length === 0) return [];
    return index
      .map((e) => {
        const title = `${e.page} ${e.heading}`.toLowerCase();
        const body = e.text.toLowerCase();
        if (!words.every((w) => title.includes(w) || body.includes(w)))
          return null;
        const score = words.reduce(
          (s, w) =>
            s + (title.includes(w) ? 10 : 0) + (body.includes(w) ? 1 : 0),
          0,
        );
        return { e, score };
      })
      .filter((x): x is { e: SearchEntry; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.e);
  }, [index, query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  const snippet = (text: string) => {
    const w = query.toLowerCase().split(/\s+/).filter(Boolean)[0] ?? "";
    const at = w ? text.toLowerCase().indexOf(w) : -1;
    const start = Math.max(0, at - 50);
    return `${start > 0 ? "…" : ""}${text.slice(start, start + 140)}${text.length > start + 140 ? "…" : ""}`;
  };

  return (
    <>
      {/* Portalled: the header's backdrop-blur makes it the containing
          block for fixed children, which clipped the overlay to the header. */}
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 grid items-start justify-items-center px-4 pt-[12vh]">
              <button
                type="button"
                aria-label="Close search"
                tabIndex={-1}
                className="absolute inset-0 bg-[#18161B]/30 backdrop-blur-[2px]"
                onClick={() => setOpen(false)}
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Search the docs"
                className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-[#18161B]/10 bg-[#FFFFFF] font-(family-name:--font-geist) text-[#18161B] shadow-2xl"
              >
                <div className="flex items-center gap-2 border-b border-[#18161B]/10 px-4">
                  <Search
                    className="size-4 text-[#18161B]/50"
                    aria-hidden="true"
                  />
                  <input
                    ref={input}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActive(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setActive((a) => Math.min(a + 1, results.length - 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setActive((a) => Math.max(a - 1, 0));
                      } else if (e.key === "Enter" && results[active]) {
                        go(results[active].href);
                      }
                    }}
                    placeholder="Webhooks, scopes, lock a pot…"
                    aria-label="Search"
                    className="h-12 flex-1 bg-transparent text-[15px] text-[#18161B] outline-none placeholder:text-[#18161B]/40"
                  />
                  <kbd className="rounded border border-[#18161B]/15 px-1.5 font-mono text-[11px] text-[#18161B]/55">
                    esc
                  </kbd>
                </div>
                <ul className="max-h-[55vh] overflow-y-auto p-2">
                  {query && index && results.length === 0 ? (
                    <li className="px-3 py-6 text-center text-sm text-[#18161B]/60">
                      Nothing matches “{query}”.
                    </li>
                  ) : null}
                  {results.map((r, i) => (
                    <li key={`${r.href}|${r.heading}`}>
                      <Link
                        href={r.href}
                        onClick={() => go(r.href)}
                        onMouseEnter={() => setActive(i)}
                        className={cn(
                          "grid gap-0.5 rounded-xl px-3 py-2.5",
                          i === active ? "bg-[#18161B]/[0.05]" : "",
                        )}
                      >
                        <span className="text-[11px] text-[#18161B]/55">
                          {r.group} · {r.page}
                        </span>
                        <span className="text-[14px] font-medium text-[#18161B]">
                          {r.heading}
                        </span>
                        <span className="line-clamp-2 text-[12.5px] text-[#18161B]/65">
                          {snippet(r.text)}
                        </span>
                      </Link>
                    </li>
                  ))}
                  {!query ? (
                    <li className="px-3 py-6 text-center text-sm text-[#18161B]/55">
                      Search every page and heading.
                    </li>
                  ) : null}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
