"use client";

import {
  ArrowRight,
  BadgeCheck,
  Check,
  Eye,
  Globe2,
  PenLine,
  QrCode,
  Radio,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "@/lib/utils";
import { EYEBROW, GUTTER, H2, Reveal, SECTION } from "./kit";
import { Card } from "./money";

// Cash out, via Gaian: digital dollars in, local money out. Each card is a
// small piece of the real screen (GaianCashOut.tsx, GaianVerification.tsx,
// MarketsScreen's Cash out panel), in the order a person meets them. What
// the cards do is what the code does; the figures and the name are examples
// and say so. Where this runs is the README's sentence, not a stronger one.

const MONO = "font-(family-name:--font-landing-mono)";
const EXAMPLE = cn(MONO, "text-[10px] text-[#18161B]/45");

/** Gaian's own sample VietQR shape; drawn, not paid. */
const SAMPLE_QR =
  "00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B";

function VerifyMock() {
  const rows = [
    { name: "Vietnam", state: "Ready", on: true },
    { name: "Philippines", state: "Checking", on: false },
    { name: "Brazil", state: "Not yet", on: false },
  ];
  return (
    <div className="grid w-full max-w-[280px] gap-3 text-[#18161B]">
      <p className="text-[12px]">
        <span className="font-medium">Ready in 1 of 8 countries.</span>{" "}
        <span className="text-[#18161B]/55">Gaian checks you once.</span>
      </p>
      <ul className="grid gap-1.5">
        {rows.map((r) => (
          <li
            key={r.name}
            className="flex items-center justify-between rounded-xl border border-[#18161B]/10 px-3 py-2 text-[12px]"
          >
            <span className={r.on ? "font-medium" : ""}>{r.name}</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px]",
                r.on
                  ? "bg-[#18161B] text-white"
                  : "border border-[#18161B]/15 text-[#18161B]/60",
              )}
            >
              {r.state}
            </span>
          </li>
        ))}
      </ul>
      <span className="justify-self-start rounded-full bg-[#F4F0ED] px-3 py-1.5 text-[11px]">
        Verify with Gaian ↗
      </span>
    </div>
  );
}

function QrMock() {
  return (
    <div className="flex w-full max-w-[300px] flex-col items-center gap-3 text-[#18161B]">
      <div className="relative size-[132px] rounded-2xl border border-[#18161B]/10 p-2.5">
        <QRCodeSVG
          value={SAMPLE_QR}
          size={112}
          fgColor="#18161B"
          bgColor="#FFFFFF"
          className="size-full"
        />
        {/* The scan line: where a camera would be reading. */}
        <span className="cashout-scan pointer-events-none absolute inset-x-2 top-3 h-px bg-[#18161B]/50" />
      </div>
      <div className="w-full rounded-2xl bg-[#F4F0ED] px-4 py-3">
        <p className="text-[10px] uppercase tracking-[0.14em] text-[#18161B]/55">
          Pays
        </p>
        <p className="mt-0.5 text-[14px] font-medium">Nguyen Van A</p>
        <p className="text-[11px] text-[#18161B]/60">A bank · Vietnam</p>
      </div>
      <p className={EXAMPLE}>Example recipient</p>
    </div>
  );
}

function PriceMock() {
  const lines = [
    ["They receive", "50,000 VND"],
    ["You pay", "1.97 USDC"],
    ["Gaian's rate", "25,805 VND / USDC"],
    ["Fees, in that price", "0.01 USD"],
  ];
  return (
    <div className="grid w-full max-w-[300px] gap-3 text-[#18161B]">
      <dl className="grid gap-2 text-[12px]">
        {lines.map(([k, v], i) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-[#18161B]/55">{k}</dt>
            <dd className={cn("tabular-nums", i < 2 && "font-medium")}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center gap-3 rounded-2xl border border-[#18161B]/10 px-3 py-2">
        <svg
          viewBox="0 0 36 36"
          className="size-8 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            stroke="#18161B"
            strokeOpacity="0.1"
            strokeWidth="3"
          />
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            stroke="#18161B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="94.2"
            strokeDashoffset="36"
            className="cashout-clock"
          />
        </svg>
        <div className="text-[11px] leading-tight">
          <p className="font-medium tabular-nums">1:14 left</p>
          <p className="text-[#18161B]/55">Gaian holds a price for 2:00</p>
        </div>
      </div>
      <p className={EXAMPLE}>Example figures</p>
    </div>
  );
}

function SignMock() {
  const checks = [
    "Exactly 1.97 USDC",
    "To Gaian's deposit address",
    "With this order's memo",
    "Cannot land after it expires",
  ];
  return (
    <div className="grid w-full max-w-[300px] gap-2.5 text-[#18161B]">
      <p className="text-[11px] text-[#18161B]/55">
        Checked by Claus, before and after you sign
      </p>
      <ul className="grid gap-1.5">
        {checks.map((c, i) => (
          <li
            key={c}
            className="cashout-check flex items-center gap-2 text-[12px]"
            style={{ animationDelay: `${0.25 * i}s` }}
          >
            <span className="flex size-4 items-center justify-center rounded-full bg-[#18161B] text-white">
              <Check className="size-2.5" strokeWidth={3} />
            </span>
            {c}
          </li>
        ))}
      </ul>
      <span className="mt-1 flex items-center justify-center gap-2 rounded-full bg-[#18161B] px-4 py-2 text-[12px] text-white">
        <PenLine className="size-3.5" /> Sign in your wallet
      </span>
    </div>
  );
}

function FollowMock() {
  const steps = [
    { label: "Waiting for your USDC", done: true },
    { label: "Gaian received it", done: true },
    { label: "Paying the recipient", done: true },
    { label: "Paid. They have the money.", done: true, last: true },
  ];
  return (
    <div className="w-full max-w-[280px] text-[#18161B]">
      <ol className="relative grid gap-3 pl-6">
        <span className="absolute top-1.5 bottom-1.5 left-[7px] w-px bg-[#18161B]/15" />
        {steps.map((s) => (
          <li key={s.label} className="relative text-[12px]">
            <span
              className={cn(
                "absolute top-0.5 -left-6 flex size-[15px] items-center justify-center rounded-full",
                s.last
                  ? "bg-[#18161B] text-white"
                  : "border border-[#18161B]/30 bg-white",
              )}
            >
              {s.last ? <Check className="size-2.5" strokeWidth={3} /> : null}
            </span>
            <span className={s.last ? "font-medium" : "text-[#18161B]/65"}>
              {s.label}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[11px] text-[#18161B]/55">
        One email when it ends · On Stellar ↗
      </p>
    </div>
  );
}

function RatesMock() {
  const rows = [
    ["Vietnam", "VND"],
    ["Philippines", "PHP"],
    ["Brazil", "BRL"],
    ["Colombia", "COP"],
  ];
  return (
    <div className="grid w-full max-w-[300px] gap-2 text-[#18161B]">
      <p className="text-[11px] text-[#18161B]/55">
        $1 in each country&rsquo;s money, beside Reflector&rsquo;s rate
      </p>
      <ul className="grid gap-1">
        {rows.map(([name, code]) => (
          <li
            key={code}
            className="flex items-center justify-between border-b border-[#18161B]/10 py-1.5 text-[12px] last:border-0"
          >
            <span>{name}</span>
            <span className={cn(MONO, "text-[#18161B]/60")}>{code}</span>
          </li>
        ))}
      </ul>
      <p className={EXAMPLE}>Which countries appear is Gaian&rsquo;s answer</p>
    </div>
  );
}

/** The bridge in one line, above the cards. */
function Bridge() {
  const legs = [
    ["Customer pays", "USDC"],
    ["Split into your pots", "on Stellar"],
    ["Your wallet", "you sign"],
    ["Gaian", "converts"],
    ["Their bank", "local money"],
  ];
  return (
    <div className="mt-10 flex flex-wrap items-center gap-2 sm:mt-12">
      {legs.map(([a, b], i) => (
        <div key={a} className="flex items-center gap-2">
          <span
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[12px]",
              i === 3
                ? "bg-[#18161B] text-white"
                : "bg-[#18161B]/[0.05] text-[#18161B]",
            )}
          >
            {a}{" "}
            <span className={i === 3 ? "text-white/60" : "text-[#18161B]/50"}>
              · {b}
            </span>
          </span>
          {i < legs.length - 1 ? (
            <ArrowRight className="size-3.5 text-[#18161B]/35" aria-hidden />
          ) : null}
        </div>
      ))}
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

      <Reveal delay={0.12}>
        <Bridge />
      </Reveal>

      <div className="mt-8 grid gap-5 md:grid-cols-6">
        <Reveal delay={0.12} className="md:col-span-2">
          <Card
            title="1 · Verify once"
            blurb="Gaian checks your identity on its own page. Claus never sees your documents, and each country opens on its own."
            icon={<BadgeCheck className="size-3.5" />}
          >
            <VerifyMock />
          </Card>
        </Reveal>
        <Reveal delay={0.18} className="md:col-span-2">
          <Card
            title="2 · Read the QR"
            blurb="Paste what a bank or e-wallet code holds. You see who it pays before any money is mentioned."
            icon={<QrCode className="size-3.5" />}
          >
            <QrMock />
          </Card>
        </Reveal>
        <Reveal delay={0.24} className="md:col-span-2">
          <Card
            title="3 · See Gaian's price"
            blurb="What they receive, what you pay, the rate and the fees. It is the binding figure, held for two minutes."
            icon={<Eye className="size-3.5" />}
          >
            <PriceMock />
          </Card>
        </Reveal>
        <Reveal delay={0.12} className="md:col-span-2">
          <Card
            title="4 · Sign once"
            blurb="Gaian builds the payment; Claus checks it is the one you were shown. Short of USDC? It moves the difference from your balance first."
            icon={<PenLine className="size-3.5" />}
          >
            <SignMock />
          </Card>
        </Reveal>
        <Reveal delay={0.18} className="md:col-span-2">
          <Card
            title="5 · Follow it"
            blurb="The order is followed until Gaian has paid, by its own updates and by asking again. A finished payment never reopens."
            icon={<Radio className="size-3.5" />}
          >
            <FollowMock />
          </Card>
        </Reveal>
        <Reveal delay={0.24} className="md:col-span-2">
          <Card
            title="Rates, before you start"
            blurb="Markets lists what a dollar becomes in each country Gaian pays out to, and how far it is from the market rate."
            icon={<Globe2 className="size-3.5" />}
          >
            <RatesMock />
          </Card>
        </Reveal>
      </div>

      <Reveal delay={0.12}>
        <ul className="mt-8 grid gap-x-8 gap-y-3 border-t border-[#18161B]/10 pt-6 text-[14px] leading-snug text-[#18161B]/70 md:grid-cols-3">
          <li>
            <span className="font-medium text-[#18161B]">
              Claus still holds no key.
            </span>{" "}
            The payment leaves your wallet with your signature, and nothing is
            written to your books as a sale.
          </li>
          <li>
            <span className="font-medium text-[#18161B]">
              Public is what Stellar makes public.
            </span>{" "}
            The amount and addresses, as with any Stellar payment. Never your
            identity or the recipient&rsquo;s name.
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
