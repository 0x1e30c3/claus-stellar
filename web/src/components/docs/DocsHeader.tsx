"use client";

import { Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { REPO } from "@/features/docs/catalog";
import { DocsNav } from "./DocsNav";
import { DocsSearch, DocsSearchButton } from "./DocsSearch";

export function DocsHeader() {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const [below, setBelow] = useState(64);
  const pathname = usePathname();
  // A drawer left open across a navigation would cover the page it led to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close on every route change
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (open && bar.current)
      setBelow(bar.current.getBoundingClientRect().bottom);
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header
      ref={bar}
      className="sticky top-0 z-40 border-b border-[#18161B]/10 bg-[#FBFAF8]/90 backdrop-blur"
    >
      <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-4 px-4 sm:px-6">
        <button
          type="button"
          className="-ml-1 rounded-lg p-1.5 lg:hidden"
          aria-label={open ? "Close the menu" : "Open the menu"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
        <Link
          href="/"
          className="flex items-center gap-2"
          aria-label="Claus home"
        >
          <Image src="/assets/claus.svg" alt="" width={28} height={28} />
          <span className="text-[15px] font-medium tracking-[-0.01em]">
            Claus
          </span>
        </Link>
        <Link
          href="/docs"
          className="rounded-full border border-[#18161B]/12 px-2.5 py-0.5 text-[12px] text-[#18161B]/70"
        >
          Docs
        </Link>
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden sm:block">
            <DocsSearchButton />
          </div>
          <a
            href={REPO}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden text-[13px] text-[#18161B]/70 hover:text-[#18161B] md:inline"
          >
            GitHub
          </a>
          <Link
            href="/dashboard"
            className="rounded-full bg-[#18161B] px-4 py-2 text-[13px] font-medium text-white"
          >
            Open the app
          </Link>
        </div>
      </div>
      <div className="px-4 pb-3 sm:hidden">
        <DocsSearchButton />
      </div>
      <DocsSearch />
      {/* Portalled for the same reason as search: the header's backdrop-blur
          would make it the containing block and clip the drawer to it. */}
      {open
        ? createPortal(
            <div
              className="claus-docs fixed inset-x-0 bottom-0 z-40 overflow-y-auto border-t border-[#18161B]/10 bg-[#FBFAF8] px-4 py-6 font-(family-name:--font-geist) text-[#18161B] lg:hidden"
              style={{ top: below }}
            >
              <DocsNav onNavigate={() => setOpen(false)} />
            </div>,
            document.body,
          )
        : null}
    </header>
  );
}
