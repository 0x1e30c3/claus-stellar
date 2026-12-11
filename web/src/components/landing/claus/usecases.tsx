"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { Reveal } from "./kit";

/**
 * Who it is for, told as what happens to them. Deliberately not quotes:
 * nobody has used this with real money yet, and an invented testimonial
 * with a real-sounding name is a claim this page will not make.
 */
const CASES: { who: string; story: string; uses: string }[] = [
  {
    who: "A freelancer",
    story:
      "Sends one invoice in euros. The client pays in USDC, a fifth goes straight to the tax pot, and the rest can be withdrawn the same hour.",
    uses: "Invoices · FX · Splits",
  },
  {
    who: "A small shop",
    story:
      "Pastes a design into the canvas, prices four items, publishes. Every sale settles down the same path as an invoice, sold-out items refuse themselves.",
    uses: "Storefront · Builder",
  },
  {
    who: "A developer",
    story:
      "Creates a checkout with one request, drops the widget into a page, and marks the order paid when the signed webhook arrives.",
    uses: "Checkout API · Webhooks",
  },
  {
    who: "An owner with agents",
    story:
      "Lets the Payer settle what is due and the Collector draft the reminders. Above the daily limit, nothing moves until a tap on Telegram says yes.",
    uses: "Guardian · Telegram",
  },
  {
    who: "A collective",
    story:
      "Splits every payment between four members by percentage, with a fixed fee to the venue first. Nobody keeps a spreadsheet of who is owed what.",
    uses: "Split rules · Ledger",
  },
];

export function UseCases() {
  const track = useRef<HTMLDivElement>(null);
  const step = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const card = el.querySelector("article");
    const width = card ? card.getBoundingClientRect().width + 24 : 400;
    el.scrollBy({ left: dir * width, behavior: "smooth" });
  };

  return (
    <section aria-label="Who it is for" className="w-full bg-white py-20">
      <div className="mx-auto max-w-[1260px] px-6">
        <div className="mb-14 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <Reveal>
            <h2 className="text-[32px] leading-[1.1] font-normal tracking-tight text-[#18161B] md:text-[40px] lg:text-[44px]">
              Who it is <span className="font-light italic">for</span>
            </h2>
          </Reveal>
          <div className="flex gap-4">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => step(-1)}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#18161B]/20 transition-colors hover:bg-[#18161B]/5"
            >
              <ChevronLeft className="h-5 w-5 text-[#18161B]" />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => step(1)}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#18161B]/20 transition-colors hover:bg-[#18161B]/5"
            >
              <ChevronRight className="h-5 w-5 text-[#18161B]" />
            </button>
          </div>
        </div>

        <div
          ref={track}
          className="-mx-6 flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-smooth px-6 py-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {CASES.map((entry) => (
            <article
              key={entry.who}
              className="flex w-[calc(100vw-48px)] shrink-0 snap-start flex-col justify-between rounded-[32px] bg-white px-6 py-8 shadow-[0_4px_16px_rgba(0,0,0,0.08)] md:w-[427px] md:rounded-[40px] md:px-10 md:py-10"
            >
              <div>
                <p className="mb-6 text-sm font-semibold text-[#18161B]">
                  {entry.who}
                </p>
                <p className="mb-8 text-base leading-relaxed text-[#18161B]">
                  {entry.story}
                </p>
              </div>
              <p className="flex items-center gap-1 text-sm text-[#18161B]/70">
                <span aria-hidden className="text-xs">
                  ↳
                </span>
                {entry.uses}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
