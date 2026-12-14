"use client";

import { Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { trpc } from "@/trpc/react";
import { AgentsScreen } from "./screens/AgentsScreen";
import { dashFocus } from "./styles";

// The Advisor, one press away from every page instead of on a page of its
// own. A question about money usually comes up while looking at something
// else — an invoice, a balance, a payout — and leaving that page to ask it
// loses the thing the question was about.
//
// Three things this depends on:
// - The panel is mounted the first time it opens and then only hidden, so a
//   conversation survives closing it and moving between pages.
// - It animates opacity and nothing else. "How that answer was reached" and
//   the history are `position: fixed` drawers rendered inside it, and a
//   transform (or a filter, or backdrop-blur) on an ancestor would make that
//   ancestor their containing block and pin them inside the panel.
// - Escape closes the panel only when no drawer is open over it: the drawer
//   listens for Escape too, and one key should close one thing.

/** `?advisor=open` opens it, which is where the old /agents page now sends people. */
export const ADVISOR_PARAM = "advisor";

export function AdvisorLauncher() {
  const status = trpc.agents.status.useQuery(undefined, {
    staleTime: 5 * 60_000,
  });
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const show = useCallback(() => {
    setMounted(true);
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);

  // Arriving from a link that asks for it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(ADVISOR_PARAM) !== "open") return;
    show();
    url.searchParams.delete(ADVISOR_PARAM);
    window.history.replaceState(null, "", url.toString());
  }, [show]);

  useEffect(() => {
    if (!open) return;
    // Where typing goes, once the panel is there to type into.
    const id = window.setTimeout(() => {
      panel.current
        ?.querySelector<HTMLTextAreaElement>("textarea")
        ?.focus({ preventScroll: true });
    }, 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[data-run-panel="open"]')) return;
      hide();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, hide]);

  // No model on this deployment: a button that opens onto "off" is noise.
  if (!status.data?.configured) return null;

  return (
    <>
      <div
        ref={panel}
        id="advisor-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="advisor-title"
        className={cn(
          // A phone gets the whole screen, over the tab bar; a desk gets a
          // card above the button, tall enough for an answer and its rows.
          "fixed inset-0 z-[45] flex flex-col bg-(--dash-surface) pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
          "lg:inset-auto lg:right-6 lg:bottom-24 lg:h-[min(44rem,calc(100svh-8rem))] lg:w-[26rem] lg:rounded-(--dash-radius) lg:border lg:border-(--dash-line-strong) lg:pt-0 lg:pb-0 lg:shadow-[0_24px_64px_-24px_rgb(0_0_0/0.35)]",
          "transition-[opacity,visibility] duration-150 motion-reduce:transition-none",
          open ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-(--dash-line) px-4 pt-3.5 pb-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-(--dash-fg) text-(--dash-surface)">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="advisor-title" className="text-[15px] font-medium">
                Advisor
              </h2>
              <p className="text-xs leading-5 text-(--dash-ash)">
                Answers from your own rows, and shows them. It cannot move
                money.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={hide}
            aria-label="Close the Advisor"
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full text-(--dash-ash) transition-colors hover:bg-(--dash-tint) hover:text-(--dash-fg)",
              dashFocus,
            )}
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1">
          {mounted ? <AgentsScreen compact /> : null}
        </div>
      </div>

      <button
        ref={button}
        type="button"
        onClick={() => (open ? hide() : show())}
        aria-expanded={open}
        aria-controls="advisor-panel"
        aria-label={open ? "Close the Advisor" : "Ask the Advisor"}
        className={cn(
          // Above the phone's tab bar (0.75rem from the edge, 3.75rem tall),
          // in the corner on a desk.
          "fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.5rem+0.75rem)] z-[45] lg:right-6 lg:bottom-6",
          "group flex h-12 items-center gap-2 rounded-full bg-(--dash-fg) pr-4 pl-3.5 text-(--dash-surface) shadow-[0_12px_32px_-12px_rgb(0_0_0/0.45)] transition-[opacity,box-shadow] hover:opacity-90",
          dashFocus,
          // On a phone the open panel has its own close button and covers
          // the screen, so the launcher steps aside.
          open && "max-lg:invisible",
        )}
      >
        {open ? (
          <X className="size-5" aria-hidden />
        ) : (
          <Sparkles className="size-5" aria-hidden />
        )}
        <span className="text-[13px] font-semibold tracking-[0.04em]">
          {open ? "Close" : "Ask"}
        </span>
      </button>
    </>
  );
}
