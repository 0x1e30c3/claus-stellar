"use client";

import { Check, Copy } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EYEBROW, GUTTER, H2, Reveal, SECTION } from "./kit";

/**
 * Each way to be paid is shown as a small piece of the thing itself, drawn
 * in the page's own ink and paper, rather than as an icon. The amounts are
 * examples and read as such; the shapes are the real ones (a pay address,
 * an invoice number, an item that sells out, the checkout request).
 */

function Surface({
  children,
  dark = false,
}: {
  children: ReactNode;
  dark?: boolean;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative flex aspect-[4/3.4] items-center justify-center overflow-hidden rounded-[28px] p-6",
        dark ? "bg-[#18161B]" : "bg-white",
      )}
    >
      {children}
    </div>
  );
}

function LinkMock() {
  return (
    <Surface>
      <div className="w-full max-w-[260px] space-y-3">
        <div className="flex items-center justify-between gap-2 rounded-full border border-[#18161B]/10 bg-[#F4F0ED] py-2 pr-2 pl-4 text-[13px] text-[#18161B]">
          <span className="truncate">payus-plum.vercel.app/pay/rina</span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white">
            <Copy className="size-3.5" />
          </span>
        </div>
        <div className="rounded-2xl border border-[#18161B]/10 p-4">
          <p className="text-[12px] text-[#18161B]/60">@rina · Logo design</p>
          <p className="mt-1 text-[28px] font-light tracking-[-0.03em] text-[#18161B]">
            $40.00
          </p>
          <div className="mt-3 rounded-full bg-[#18161B] py-2 text-center text-[12px] font-medium text-white">
            Pay with USDC
          </div>
        </div>
      </div>
    </Surface>
  );
}

function InvoiceMock() {
  const lines: [string, string][] = [
    ["Brand identity", "€180.00"],
    ["Two revisions", "€40.00"],
  ];
  return (
    <Surface>
      <div className="w-full max-w-[260px] rounded-2xl border border-[#18161B]/10 p-4 text-[#18161B]">
        <div className="flex items-center justify-between">
          <span className="font-(family-name:--font-landing-mono) text-[11px] text-[#18161B]/60">
            INV-014
          </span>
          <span className="flex items-center gap-1 rounded-full bg-[#18161B] px-2 py-0.5 text-[10px] text-white">
            <Check className="size-3" /> Paid
          </span>
        </div>
        <ul className="mt-4 space-y-2 text-[12px]">
          {lines.map(([what, amount]) => (
            <li key={what} className="flex justify-between gap-2">
              <span className="text-[#18161B]/70">{what}</span>
              <span>{amount}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-end justify-between border-t border-[#18161B]/10 pt-3">
          <span className="text-[12px] text-[#18161B]/60">Total</span>
          <span className="text-right">
            <span className="block text-[20px] font-light tracking-[-0.02em]">
              €220.00
            </span>
            <span className="block text-[10px] text-[#18161B]/55">
              billed in USDC at the on-chain rate
            </span>
          </span>
        </div>
      </div>
    </Surface>
  );
}

function ShopMock() {
  const items: { name: string; price: string; out?: boolean }[] = [
    { name: "House blend, 250g", price: "$12" },
    { name: "Pour-over kit", price: "$34" },
    { name: "Gift card", price: "$5 to $100" },
    { name: "Cupping session", price: "$20", out: true },
  ];
  return (
    <Surface>
      <div className="w-full max-w-[260px] text-[#18161B]">
        <p className="text-[18px] font-light tracking-[-0.02em]">
          Arif&rsquo;s Roastery
        </p>
        <ul className="mt-3 divide-y divide-[#18161B]/10 border-y border-[#18161B]/10">
          {items.map((item) => (
            <li
              key={item.name}
              className={cn(
                "flex items-center justify-between gap-2 py-2 text-[12px]",
                item.out && "text-[#18161B]/45",
              )}
            >
              <span>{item.name}</span>
              {item.out ? (
                <span className="rounded-full border border-[#18161B]/20 px-2 py-0.5 text-[10px]">
                  Sold out
                </span>
              ) : (
                <span>{item.price}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Surface>
  );
}

function ApiMock() {
  return (
    <Surface dark>
      <div className="w-full max-w-[270px] font-(family-name:--font-landing-mono) text-[11px] leading-[1.7] text-white/85">
        <p>
          <span className="text-white">POST</span>{" "}
          <span className="text-white/60">/api/v1/checkouts</span>
        </p>
        <p className="text-white/60">{"{"}</p>
        <p className="pl-3">
          <span className="text-white/60">{'"amount":'}</span> {'"25.00",'}
        </p>
        <p className="pl-3">
          <span className="text-white/60">{'"currency":'}</span> {'"USD"'}
        </p>
        <p className="text-white/60">{"}"}</p>
        <div className="mt-4 flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5">
          <span className="size-1.5 rounded-full bg-white" />
          <span>checkout.paid</span>
          <span className="ml-auto text-white/50">signed</span>
        </div>
      </div>
    </Surface>
  );
}

const WAYS: { title: string; blurb: string; mock: () => ReactNode }[] = [
  {
    title: "Payment links",
    blurb: "A @username page, and a link for anything you sell.",
    mock: LinkMock,
  },
  {
    title: "Invoices",
    blurb: "One-off or recurring, priced in your own currency.",
    mock: InvoiceMock,
  },
  {
    title: "Storefronts",
    blurb: "A shop page you design, or one the Builder drafts.",
    mock: ShopMock,
  },
  {
    title: "Checkout API",
    blurb: "One request from your site, a signed webhook back.",
    mock: ApiMock,
  },
];

export function Features() {
  return (
    <section
      id={SECTION.features}
      className={cn(GUTTER, "scroll-mt-24 py-16 sm:py-24")}
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end">
        <div>
          <Reveal>
            <p className={EYEBROW}>Four ways to be paid</p>
          </Reveal>
          <Reveal delay={0.08}>
            <h2 className="mt-5 max-w-3xl font-light text-[#18161B]" style={H2}>
              What you can send someone
            </h2>
          </Reveal>
        </div>
        <Reveal delay={0.12}>
          <p className="max-w-md text-[15px] leading-relaxed text-[#18161B]/70 sm:text-base md:ml-auto">
            Every one of them ends the same way: the payer signs one USDC
            payment in their own wallet, and it is split into your pots on
            arrival.
          </p>
        </Reveal>
      </div>

      <div className="mt-12 grid gap-5 sm:mt-16 sm:grid-cols-2 lg:grid-cols-4">
        {WAYS.map((way, i) => (
          <Reveal key={way.title} delay={0.12 + i * 0.08}>
            <article className="group flex h-full flex-col rounded-[32px] bg-[#18161B]/[0.04] p-2 transition-colors duration-300 hover:bg-[#18161B]/[0.07]">
              <div className="transition-transform duration-500 group-hover:-translate-y-0.5">
                <way.mock />
              </div>
              <div className="flex items-start justify-between gap-4 px-4 pt-5 pb-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#18161B]">
                    {way.title}
                  </h3>
                  <p className="mt-1.5 text-[14px] leading-snug text-[#18161B]/70">
                    {way.blurb}
                  </p>
                </div>
                <span className="pt-0.5 font-(family-name:--font-landing-mono) text-[12px] text-[#18161B]/45">
                  {`0${i + 1}`}
                </span>
              </div>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
