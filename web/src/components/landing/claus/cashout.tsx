"use client";

import { ArrowRight, Eye, PenLine, QrCode, Radio } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EYEBROW, GUTTER, H2, Reveal, SECTION } from "./kit";

// Cash out, via Gaian: digital dollars in, local money out. What it shows is
// what the code does (server/modules/gaian, GAIAN.md): read the QR first,
// Gaian's binding price, one signature in your own wallet after Claus has
// checked the transaction, then the order followed to the end. The figures
// in the drawing are an example and say so. What it promises about where
// this runs is the README's sentence, not a stronger one.

const MONO = "font-(family-name:--font-landing-mono)";

function Step({
  n,
  icon,
  title,
  blurb,
}: {
  n: number;
  icon: ReactNode;
  title: string;
  blurb: string;
}) {
  return (
    <li className="flex gap-4 rounded-[28px] bg-[#18161B]/[0.04] p-5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#18161B] text-white">
        {icon}
      </span>
      <div>
        <p className={cn(MONO, "text-[11px] text-[#18161B]/50")}>Step {n}</p>
        <h3 className="mt-1 text-[15px] font-semibold text-[#18161B]">
          {title}
        </h3>
        <p className="mt-1.5 text-[14px] leading-snug text-[#18161B]/70">
          {blurb}
        </p>
      </div>
    </li>
  );
}

/** The bridge, drawn as the screen draws it: who, then the price. */
function BridgeMock() {
  return (
    <div className="grid w-full max-w-[520px] gap-3 text-[#18161B]">
      <div className="grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-2xl border border-[#18161B]/10 p-4">
          <p className="text-[11px] text-[#18161B]/55">You pay</p>
          <p className="mt-1 text-[26px] font-light tracking-[-0.03em]">
            1.97 <span className="text-[15px]">USDC</span>
          </p>
          <p className="mt-1 text-[11px] text-[#18161B]/55">
            from your own wallet
          </p>
        </div>
        <div className="flex items-center justify-center">
          <span className="flex items-center gap-1.5 rounded-full bg-[#18161B] px-3 py-1.5 text-[12px] text-white">
            Gaian <ArrowRight className="size-3.5" />
          </span>
        </div>
        <div className="rounded-2xl border border-[#18161B]/10 bg-[#F4F0ED] p-4">
          <p className="text-[11px] text-[#18161B]/55">They receive</p>
          <p className="mt-1 text-[26px] font-light tracking-[-0.03em]">
            50,000 <span className="text-[15px]">VND</span>
          </p>
          <p className="mt-1 text-[11px] text-[#18161B]/55">
            in their bank, by QR
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#18161B]/10 px-4 py-3 text-[12px]">
        <span>
          <span className="text-[#18161B]/55">Pays </span>A named recipient ·
          their bank
        </span>
        <span className={cn(MONO, "text-[#18161B]/55")}>price held 2:00</span>
      </div>
      <p className={cn(MONO, "text-center text-[10px] text-[#18161B]/45")}>
        Example figures · checked: amount, address, memo, expiry
      </p>
    </div>
  );
}

export function CashOut() {
  return (
    <section
      id={SECTION.cashout}
      className={cn(GUTTER, "scroll-mt-24 py-16 sm:py-24")}
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end">
        <div>
          <Reveal>
            <p className={EYEBROW}>Cash out, via Gaian</p>
          </Reveal>
          <Reveal delay={0.08}>
            <h2 className="mt-5 max-w-3xl font-light text-[#18161B]" style={H2}>
              From digital dollars to local money
            </h2>
          </Reveal>
        </div>
        <Reveal delay={0.12}>
          <p className="max-w-md text-[15px] leading-relaxed text-[#18161B]/70 sm:text-base md:ml-auto">
            Customers anywhere pay you in USDC. When you want dong, pesos or
            reais, pay a local bank or e-wallet QR from your wallet, and Gaian
            pays the recipient in their own currency.
          </p>
        </Reveal>
      </div>

      <div className="mt-12 grid gap-5 sm:mt-16 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Reveal delay={0.12}>
          <div className="flex h-full min-h-[300px] items-center justify-center rounded-[32px] bg-[#18161B]/[0.04] p-2">
            <div
              aria-hidden
              className="flex h-full w-full items-center justify-center rounded-[28px] bg-white p-6"
            >
              <BridgeMock />
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.18}>
          <ol className="grid gap-3">
            <Step
              n={1}
              icon={<QrCode className="size-4" />}
              title="Read the QR"
              blurb="Paste what the code holds. You see who it pays and at which bank before any money is mentioned."
            />
            <Step
              n={2}
              icon={<Eye className="size-4" />}
              title="See Gaian's price"
              blurb="What they receive, what you pay, the rate and the fees. The price holds for two minutes."
            />
            <Step
              n={3}
              icon={<PenLine className="size-4" />}
              title="Sign once"
              blurb="Gaian builds the payment and Claus checks it is exactly the one you were shown, before and after your wallet signs."
            />
            <Step
              n={4}
              icon={<Radio className="size-4" />}
              title="Follow it"
              blurb="The order is followed until Gaian has paid, and you get one email when it ends."
            />
          </ol>
        </Reveal>
      </div>

      <Reveal delay={0.12}>
        <ul className="mt-8 grid gap-x-8 gap-y-3 border-t border-[#18161B]/10 pt-6 text-[14px] leading-snug text-[#18161B]/70 md:grid-cols-3">
          <li>
            <span className="font-medium text-[#18161B]">
              Your identity stays with Gaian.
            </span>{" "}
            It checks you once, on its own page. Claus never sees your
            documents.
          </li>
          <li>
            <span className="font-medium text-[#18161B]">
              Claus still holds no key.
            </span>{" "}
            The payment leaves your wallet with your signature, and nothing is
            written to your books as a sale.
          </li>
          <li>
            <span className="font-medium text-[#18161B]">
              Countries come from Gaian.
            </span>{" "}
            Built against Gaian&rsquo;s test network today; the list is whatever
            Gaian says it pays out to.
          </li>
        </ul>
      </Reveal>
    </section>
  );
}
