"use client";

import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Lock,
  Plus,
  Wallet,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  CurvedDivider,
  EYEBROW,
  GUTTER,
  H2,
  NIGHT,
  PAPER,
  Reveal,
  SECTION,
  useInView,
} from "./kit";

// What happens after you are paid: the balance is yours to move, and your
// savings can earn. Two sections, drawn the way Features is, as small pieces
// of the real screens. Amounts are examples and say so; the behaviour under
// them (a send that never leaves the contract, a lock that only tightens, a
// deposit that is not split) is what the contract does.

const MONO = "font-(family-name:--font-landing-mono)";

function Card({
  children,
  className,
  title,
  blurb,
  icon,
}: {
  children: ReactNode;
  className?: string;
  title: string;
  blurb: string;
  icon: ReactNode;
}) {
  return (
    <article
      className={cn(
        "group flex h-full flex-col rounded-[32px] bg-[#18161B]/[0.04] p-2 transition-colors duration-300 hover:bg-[#18161B]/[0.07]",
        className,
      )}
    >
      <div
        aria-hidden
        className="relative flex min-h-[230px] flex-1 items-center justify-center overflow-hidden rounded-[28px] bg-white p-6 transition-transform duration-500 group-hover:-translate-y-0.5"
      >
        {children}
      </div>
      <div className="flex items-start gap-3 px-4 pt-5 pb-4">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#18161B] text-white">
          {icon}
        </span>
        <div>
          <h3 className="text-[15px] font-semibold text-[#18161B]">{title}</h3>
          <p className="mt-1.5 text-[14px] leading-snug text-[#18161B]/70">
            {blurb}
          </p>
        </div>
      </div>
    </article>
  );
}

function SendMock() {
  return (
    <div className="grid w-full max-w-[460px] items-center gap-3 text-[#18161B] sm:grid-cols-[1fr_auto_1fr]">
      <div className="rounded-2xl border border-[#18161B]/10 p-4">
        <p className="text-[11px] text-[#18161B]/55">From · Yours</p>
        <p className="mt-1 text-[24px] font-light tracking-[-0.03em]">
          $120.00
        </p>
        <p className="mt-1 text-[11px] text-[#18161B]/55">
          after: <span className="text-[#18161B]">$100.00</span>
        </p>
      </div>
      <div className="flex items-center justify-center">
        <span className="flex items-center gap-1.5 rounded-full bg-[#18161B] px-3 py-1.5 text-[12px] text-white">
          $20.00 <ArrowRight className="size-3.5" />
        </span>
      </div>
      <div className="rounded-2xl border border-[#18161B]/10 bg-[#F4F0ED] p-4">
        <p className="text-[11px] text-[#18161B]/55">To</p>
        <p className="mt-1 text-[24px] font-light tracking-[-0.03em]">@kopi</p>
        <p className="mt-1 text-[11px] text-[#18161B]/55">
          in their balance, now
        </p>
      </div>
      <p
        className={cn(
          MONO,
          "text-center text-[10px] text-[#18161B]/45 sm:col-span-3",
        )}
      >
        send(you, Payable, @kopi, 20.00) · no token transfer
      </p>
    </div>
  );
}

function ReceiveMock() {
  return (
    <div className="flex w-full max-w-[240px] flex-col items-center gap-3 text-[#18161B]">
      <div className="flex gap-1 rounded-full bg-[#F4F0ED] p-1 text-[11px]">
        <span className="rounded-full bg-[#18161B] px-3 py-1 text-white">
          Pay link
        </span>
        <span className="px-3 py-1 text-[#18161B]/60">Wallet address</span>
      </div>
      <div className="size-[124px] rounded-xl border border-[#18161B]/10 p-2">
        <QRCodeSVG
          value="https://payus-plum.vercel.app/pay/rina"
          size={108}
          fgColor="#18161B"
          bgColor="#FFFFFF"
          className="size-full"
        />
      </div>
      <p className={cn(MONO, "text-[11px] text-[#18161B]/60")}>
        /pay/rina · split on arrival
      </p>
    </div>
  );
}

function DepositMock() {
  const from = [
    { who: "Your wallet", address: "GCS3…OPZU" },
    { who: "A friend's wallet", address: "GBS4…6S3K" },
  ];
  return (
    <div className="w-full max-w-[250px] space-y-2 text-[#18161B]">
      {from.map((f) => (
        <div
          key={f.who}
          className="flex items-center justify-between gap-2 rounded-full border border-[#18161B]/10 py-1.5 pr-1.5 pl-3 text-[12px]"
        >
          <span className="flex items-center gap-2">
            <Wallet className="size-3.5 text-[#18161B]/60" />
            {f.who}
          </span>
          <span className={cn(MONO, "text-[10px] text-[#18161B]/50")}>
            {f.address}
          </span>
        </div>
      ))}
      <div className="flex justify-center py-0.5">
        <ArrowDownLeft className="size-4 rotate-[-45deg] text-[#18161B]/40" />
      </div>
      <div className="rounded-2xl bg-[#F4F0ED] p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-[#18161B]/60">Savings pot</span>
          <span className="text-[18px] font-light tracking-[-0.02em]">
            +$50.00
          </span>
        </div>
        <p className="mt-1 text-[10px] text-[#18161B]/55">
          all of it, not split: a top-up is not a sale
        </p>
      </div>
    </div>
  );
}

function LockMock() {
  return (
    <div className="w-full max-w-[250px] text-[#18161B]">
      <div className="flex items-center justify-between">
        <span className="text-[13px]">Emergency pot</span>
        <span className="flex items-center gap-1 rounded-full border border-[#18161B]/15 px-2 py-0.5 text-[10px]">
          <Lock className="size-3" /> Locked
        </span>
      </div>
      <p className="mt-2 text-[26px] font-light tracking-[-0.03em]">
        $310.00
        <span className="text-[13px] text-[#18161B]/50"> of $500.00</span>
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#18161B]/10">
        <div className="h-full w-[62%] rounded-full bg-[#18161B]" />
      </div>
      <ul className="mt-4 space-y-1.5 text-[11px]">
        <li className="flex justify-between">
          <span className="text-[#18161B]/60">Later date, higher goal</span>
          <span>accepted</span>
        </li>
        <li className="flex justify-between">
          <span className="text-[#18161B]/60">Unlock early</span>
          <span className={MONO}>Error #19</span>
        </li>
      </ul>
    </div>
  );
}

function WithdrawMock() {
  return (
    <div className="w-full max-w-[250px] space-y-2 text-[#18161B]">
      {[
        ["Yours", "$100.00"],
        ["Tax reserve", "$84.00"],
      ].map(([pot, amount]) => (
        <div
          key={pot}
          className="flex justify-between border-b border-[#18161B]/10 pb-2 text-[12px]"
        >
          <span className="text-[#18161B]/60">{pot}</span>
          <span>{amount}</span>
        </div>
      ))}
      <div className="mt-3 rounded-full bg-[#18161B] py-2 text-center text-[12px] text-white">
        Sign and withdraw
      </div>
      <p className="text-center text-[10px] text-[#18161B]/55">
        to your wallet, or any Stellar address
      </p>
    </div>
  );
}

export function Balance() {
  return (
    <section
      id={SECTION.balance}
      className={cn(GUTTER, "scroll-mt-24 py-16 sm:py-24")}
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end">
        <div>
          <Reveal>
            <p className={EYEBROW}>After you are paid</p>
          </Reveal>
          <Reveal delay={0.08}>
            <h2 className="mt-5 max-w-3xl font-light text-[#18161B]" style={H2}>
              A balance that does what a wallet does
            </h2>
          </Reveal>
        </div>
        <Reveal delay={0.12}>
          <p className="max-w-md text-[15px] leading-relaxed text-[#18161B]/70 sm:text-base md:ml-auto">
            Receive, send, top up, take out, lock away. Each one is a single
            transaction you sign in your own wallet, and the books follow what
            the contract did, never the other way round.
          </p>
        </Reveal>
      </div>

      <div className="mt-12 grid gap-5 sm:mt-16 md:grid-cols-6">
        <Reveal delay={0.12} className="md:col-span-4">
          <Card
            title="Send to @username"
            blurb="Move part of any open balance to another Claus account. It never leaves the contract, so it lands the moment you sign, and they need no trustline."
            icon={<ArrowUpRight className="size-3.5" />}
          >
            <SendMock />
          </Card>
        </Reveal>
        <Reveal delay={0.18} className="md:col-span-2">
          <Card
            title="Receive"
            blurb="Your pay link as a QR, split and recorded. Or your wallet address, which the screen marks as outside the books."
            icon={<ArrowDownLeft className="size-3.5" />}
          >
            <ReceiveMock />
          </Card>
        </Reveal>
        <Reveal delay={0.12} className="md:col-span-2">
          <Card
            title="Deposit from any wallet"
            blurb="Top up a pot from your wallet, or let someone else's. Only the wallet that signs pays."
            icon={<Plus className="size-3.5" />}
          >
            <DepositMock />
          </Card>
        </Reveal>
        <Reveal delay={0.18} className="md:col-span-2">
          <Card
            title="Lock a pot"
            blurb="Until a date or a goal. While it is locked it can only get stricter, you included."
            icon={<Lock className="size-3.5" />}
          >
            <LockMock />
          </Card>
        </Reveal>
        <Reveal delay={0.24} className="md:col-span-2">
          <Card
            title="Withdraw"
            blurb="Take any open balance out to your own wallet or another address. The tax set aside stays set aside until you move it."
            icon={<Wallet className="size-3.5" />}
          >
            <WithdrawMock />
          </Card>
        </Reveal>
      </div>
    </section>
  );
}

// ── Grow ───────────────────────────────────────────────────────────────────

/**
 * An example position, worked out day by day so the chart and the four
 * figures beside it come from the same arithmetic: $600 lent on day 0, $400
 * more on day 30, interest accruing daily at a flat 6.6% a year. Real rates
 * move every block; this one is held still so the example can be checked.
 */
const EXAMPLE_APR = 0.066;
const DAYS = 90;
const EXAMPLE = (() => {
  const daily = EXAMPLE_APR / 365;
  let value = 0;
  let principal = 0;
  const points: { value: number; principal: number }[] = [];
  for (let day = 0; day <= DAYS; day++) {
    if (day === 0) {
      value += 600;
      principal += 600;
    }
    if (day === 30) {
      value += 400;
      principal += 400;
    }
    points.push({ value, principal });
    value *= 1 + daily;
  }
  const last = points[points.length - 1];
  const cents = (n: number) => Math.floor(n * 100);
  return {
    points,
    valueCents: cents(last.value),
    principalCents: cents(last.principal),
    earnedCents: cents(last.value) - cents(last.principal),
  };
})();

const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function GrowthChart() {
  const [ref, inView] = useInView<HTMLDivElement>(0.3);
  const W = 520;
  const H = 200;
  const earned = EXAMPLE.points.map((p) => p.value - p.principal);
  const max = earned[DAYS] * 1.15;
  const x = (i: number) => (i / DAYS) * W;
  const y = (v: number) => H - (v / max) * H;
  const line = earned
    .map(
      (v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`,
    )
    .join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const ticks = [5, 10];
  return (
    <div ref={ref} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label={`Example: interest earned rises from $0 to ${usd(EXAMPLE.earnedCents)} over ${DAYS} days, faster after a second deposit on day 30.`}
      >
        <defs>
          <linearGradient id="grow-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={0}
              x2={W}
              y1={y(t)}
              y2={y(t)}
              stroke="#ffffff"
              strokeOpacity="0.07"
            />
            <text
              x={0}
              y={y(t) - 6}
              fill="#ffffff"
              fillOpacity="0.4"
              fontSize="11"
            >
              ${t}
            </text>
          </g>
        ))}
        <line
          x1={x(30)}
          x2={x(30)}
          y1={0}
          y2={H}
          stroke="#ffffff"
          strokeOpacity="0.25"
          strokeDasharray="3 4"
        />
        <text
          x={x(30) + 8}
          y={14}
          fill="#ffffff"
          fillOpacity="0.6"
          fontSize="11"
        >
          +$400 put in, day 30
        </text>
        <path
          d={area}
          fill="url(#grow-fill)"
          className="transition-opacity duration-1000"
          style={{ opacity: inView ? 1 : 0 }}
        />
        <path
          d={line}
          fill="none"
          stroke="#ffffff"
          strokeWidth="2"
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset={inView ? 0 : 1}
          style={{
            transition: "stroke-dashoffset 1.8s cubic-bezier(0.16,1,0.3,1)",
          }}
        />
        <circle
          cx={x(DAYS)}
          cy={y(earned[DAYS])}
          r="4"
          fill="#ffffff"
          className="transition-opacity delay-1000 duration-500"
          style={{ opacity: inView ? 1 : 0 }}
        />
        <text
          x={x(DAYS) - 8}
          y={y(earned[DAYS]) - 12}
          textAnchor="end"
          fill="#ffffff"
          fontSize="13"
          className="transition-opacity delay-1000 duration-500"
          style={{ opacity: inView ? 1 : 0 }}
        >
          +{usd(EXAMPLE.earnedCents)}
        </text>
      </svg>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-white/60">
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-5 bg-white" /> Earned so far
        </span>
        <span className="ml-auto">Day 0 to day {DAYS}</span>
      </div>
    </div>
  );
}

const STEPS: { title: string; body: string }[] = [
  {
    title: "Choose where it grows",
    body: "Lend in a Blend pool, deposit in a DeFindex vault, or buy a tokenized US Treasury bond. Each card says how it pays and what can go wrong, before you sign anything.",
  },
  {
    title: "Set it aside for a pot",
    body: "A pot's goal counts what is in the pot and what is growing for it, in every place at once. Claus keeps the pot's lock for that money too, and will not build the withdrawal early.",
  },
  {
    title: "Watched, every hour",
    body: "Worth now, what you put in and what it earned, read from the chain each time. If a pool cannot pay out all of it today, or is nearly fully lent, you hear about it.",
  },
];

/** The three kinds of place, as the dashboard's cards describe them. No rates: those move, and are read live. */
const PLACES: { kind: string; name: string; pays: string; mind: string }[] = [
  {
    kind: "Lending",
    name: "Blend",
    pays: "Borrowers pay interest, at the pool's own rate.",
    mind: "Waits when the pool is fully lent.",
  },
  {
    kind: "Vault",
    name: "DeFindex",
    pays: "Its strategies lend on, compounded into the share price.",
    mind: "Rate measured from the price, not promised.",
  },
  {
    kind: "Treasury bond",
    name: "Etherfuse USTRY",
    pays: "US Treasury yield, as the token's price rises.",
    mind: "Issuer can freeze it. Not for US persons.",
  },
];

const HONEST: string[] = [
  "The rate moves with every loan and repayment. What you see is a reading, not a promise.",
  "Blend, DeFindex and Etherfuse are third parties. Each carries its own risk, and the screen lists it before you sign.",
  "A Treasury bond's issuer can freeze or claw back the token, and it is not offered to US persons. You confirm you may hold it before buying.",
  "Money there is outside Claus's books. A pot's lock reaches in only as far as Claus refusing to build the withdrawal: the venue itself would pay you, because the position is yours.",
  "A vault or a bond publishes no rate, so Claus measures one from its price and shows nothing until it has a week of readings.",
];

export function Grow() {
  const figures: [string, string][] = [
    ["Worth now", usd(EXAMPLE.valueCents)],
    ["You put in", usd(EXAMPLE.principalCents)],
    ["Earned", `+${usd(EXAMPLE.earnedCents)}`],
    ["Rate", `${(EXAMPLE_APR * 100).toFixed(1)}%`],
  ];
  return (
    <section id={SECTION.grow} className="scroll-mt-24">
      <CurvedDivider fill={NIGHT} />
      <div className={cn(GUTTER, "bg-[#0A0B11] py-16 text-white sm:py-24")}>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
          <div>
            <Reveal>
              <p className="text-[11px] tracking-[0.2em] text-white/55 uppercase">
                Grow
              </p>
            </Reveal>
            <Reveal delay={0.08}>
              <h2 className="mt-5 max-w-xl font-light" style={H2}>
                Savings that earn while they wait
              </h2>
            </Reveal>
            <Reveal delay={0.12}>
              <p className="mt-6 max-w-md text-[15px] leading-relaxed text-white/70 sm:text-base">
                Lend USDC on Stellar, put it in a vault, or hold a tokenized
                Treasury bond. Claus shows you exactly what each is worth and
                what it has earned, read from the chain itself.
              </p>
            </Reveal>
            <ol className="mt-10 space-y-6">
              {STEPS.map((step, i) => (
                <Reveal key={step.title} delay={0.16 + i * 0.06}>
                  <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
                    <span
                      className={cn(MONO, "pt-0.5 text-[12px] text-white/45")}
                    >
                      {`0${i + 1}`}
                    </span>
                    <div>
                      <h3 className="text-[15px] font-medium">{step.title}</h3>
                      <p className="mt-1 text-[14px] leading-snug text-white/65">
                        {step.body}
                      </p>
                    </div>
                  </li>
                </Reveal>
              ))}
            </ol>
          </div>

          <Reveal delay={0.12}>
            <div className="rounded-[32px] border border-white/10 bg-white/[0.04] p-2">
              <div className="rounded-[26px] bg-white/[0.03] p-5 sm:p-7">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[13px] text-white/70">Grow your savings</p>
                  <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] text-white/60">
                    Example figures
                  </span>
                </div>
                <ul className="mt-6 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-3">
                  {PLACES.map((place) => (
                    <li key={place.name} className="bg-[#0F1017] p-4">
                      <p className="text-[10px] tracking-[0.14em] text-white/50 uppercase">
                        {place.kind}
                      </p>
                      <p className="mt-1.5 text-[15px] font-light">
                        {place.name}
                      </p>
                      <p className="mt-2 text-[12px] leading-relaxed text-white/70">
                        {place.pays}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-white/50">
                        {place.mind}
                      </p>
                    </li>
                  ))}
                </ul>
                <dl className="mt-6 grid grid-cols-2 gap-y-6 border-y border-white/10 py-6 sm:grid-cols-4">
                  {figures.map(([name, value]) => (
                    <div key={name} className="min-w-0">
                      <dt className="text-[10px] tracking-[0.14em] text-white/50 uppercase">
                        {name}
                      </dt>
                      <dd className="mt-1.5 text-[22px] font-light tracking-[-0.02em] sm:text-[26px]">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-6">
                  <GrowthChart />
                </div>
                <p className="mt-5 text-[11px] leading-relaxed text-white/50">
                  One position, for example: $600 put in on day 0 and $400 more
                  on day 30, at a rate held flat at{" "}
                  {(EXAMPLE_APR * 100).toFixed(1)}% a year so the example can be
                  checked. Earned is worth now less what went in, the same sum
                  the dashboard does.
                </p>
              </div>
            </div>
          </Reveal>
        </div>

        <ul className="mt-14 grid gap-px overflow-hidden rounded-[24px] bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {HONEST.map((line, i) => (
            <Reveal key={line} delay={0.08 + i * 0.05} className="h-full">
              <li className="h-full bg-[#0A0B11] p-5 text-[13px] leading-relaxed text-white/70">
                {line}
              </li>
            </Reveal>
          ))}
        </ul>
      </div>
      <div className="bg-[#0A0B11]">
        <CurvedDivider fill={PAPER} />
      </div>
    </section>
  );
}
