"use client";

import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { LIVE_SEATS, TABLE } from "./agents";
import {
  CurvedDivider,
  EYEBROW,
  GUTTER,
  H2,
  PAPER,
  prefersReducedMotion,
  Reveal,
  SECTION,
  useInView,
} from "./kit";

/**
 * Three figures anyone can check against the repository. A number on this
 * page that a reader could not go and verify does not belong on it.
 */
const CARDS: {
  minHeight: string;
  video: string;
  poster: string;
  stat: string;
  description: string;
}[] = [
  {
    minHeight: "min-h-[450px]",
    video: "/landing/arrive.mp4",
    poster: "/landing/arrive.jpg",
    stat: "0",
    description:
      "Keys we hold to your money. Every payment is signed in the payer's own wallet",
  },
  {
    minHeight: "min-h-[350px]",
    video: "/landing/split.mp4",
    poster: "/landing/split.jpg",
    stat: "1¢",
    description:
      "The smallest piece a split will cut. Nothing is rounded away, nothing invented",
  },
  {
    minHeight: "min-h-[450px]",
    video: "/landing/council.mp4",
    poster: "/landing/council.webp",
    stat: "1×",
    description:
      "How often a payment is recorded, however many times it is reported",
  },
];

const row = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.2 } },
};
const card = {
  hidden: { opacity: 0, y: 30 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, ease: "easeOut" as const },
  },
};

export function Insights() {
  return (
    <div
      id={SECTION.how}
      className="scroll-mt-24 rounded-t-[32px] bg-white md:rounded-t-[56px]"
    >
      <div className="flex flex-col gap-[90px] px-6 py-20 md:px-12 lg:px-[60px]">
        <div className="flex max-w-[560px] flex-col gap-8">
          <Reveal>
            <h2 className="text-4xl font-medium leading-none tracking-[-0.03em] text-[#18161B] md:text-5xl lg:text-6xl">
              The short version
            </h2>
          </Reveal>
          <p className="max-w-[400px] text-base text-[#49484F] md:text-lg lg:text-xl">
            Three numbers worth knowing before you send your first link
          </p>
        </div>

        <motion.div
          className="flex flex-col items-stretch gap-5 lg:flex-row lg:items-end"
          variants={row}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
        >
          {CARDS.map((entry) => (
            <motion.div
              key={entry.stat}
              variants={card}
              className={cn(
                "relative flex flex-1 flex-col justify-end overflow-hidden rounded-[40px] p-10",
                entry.minHeight,
              )}
            >
              <video
                ref={(el) => {
                  if (el) el.muted = true;
                }}
                className="absolute inset-0 h-full w-full object-cover"
                poster={entry.poster}
                autoPlay
                loop
                muted
                playsInline
                preload="metadata"
              >
                <source src={entry.video} type="video/mp4" />
              </video>
              {/* The films are dark paintings; a paper wash keeps the ink
                  figures legible over them. */}
              <div className="absolute inset-0 bg-[#F4F0ED]/75" />
              <div className="relative z-10 flex max-w-[388px] flex-col gap-5">
                <span className="text-5xl font-medium leading-none text-[#18161B] md:text-[60px]">
                  {entry.stat}
                </span>
                <p className="text-lg text-[#18161B]/80 md:text-[22px]">
                  {entry.description}
                </p>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </div>
      <CurvedDivider fill={PAPER} />
    </div>
  );
}

/** Ease-out cubic, so the number feels like it lands. */
function useCountUp(target: number, active: boolean, duration = 1000) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!active) return;
    if (prefersReducedMotion()) return setValue(target);
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, active, duration]);
  return value;
}

const CODE = TABLE.filter((s) => s.engine === "code").length;
const MODEL = TABLE.length - CODE;

const STATS: { value: number; description: string }[] = [
  {
    value: CODE,
    description: "Seats that move money, plain code with no model",
  },
  {
    value: MODEL,
    description: "Seats that think, and may only propose or draft",
  },
  {
    value: 0,
    description: "Payments an agent can make without your rules saying yes",
  },
];

function Stat({
  entry,
  active,
}: {
  entry: (typeof STATS)[number];
  active: boolean;
}) {
  const value = useCountUp(entry.value, active);
  return (
    <div className="flex flex-col gap-3">
      <span className="text-[40px] font-light leading-[0.9] tracking-[-0.03em] text-[#18161B] md:text-[68px]">
        {value}
      </span>
      <p className="text-base leading-snug text-[#18161B]/65 md:text-lg">
        {entry.description}
      </p>
    </div>
  );
}

/** The twelve seats: who does what, and which of them is a model. */
export function Table() {
  const [ref, inView] = useInView<HTMLElement>(0.1);
  const headline = useCountUp(TABLE.length, inView, 1400);

  return (
    <section
      ref={ref}
      id={SECTION.table}
      className="scroll-mt-24 overflow-hidden pt-[130px] md:pt-[200px]"
    >
      <div className="mx-auto flex max-w-[1260px] flex-col items-center gap-[60px] px-6 text-center">
        <div className="flex max-w-[560px] flex-col items-center gap-5">
          <span className="rounded-full border border-[#18161B]/10 bg-white px-4 py-2 text-[13px] text-[#18161B]/70">
            Proposed by a model, decided by a rule
          </span>
          <h2 className="font-light text-[#18161B]" style={H2}>
            A table of agents around your money
          </h2>
          <span className="mt-2 text-[60px] font-light leading-none tracking-[-0.03em] text-[#18161B] md:text-[100px] lg:text-[120px]">
            {headline}
          </span>
          <p className="text-base text-[#18161B]/65 md:text-lg">
            {LIVE_SEATS === TABLE.length
              ? "Seats, every one of them built"
              : `Seats, ${LIVE_SEATS} of them built`}
          </p>
        </div>

        <div className="grid w-full max-w-[840px] grid-cols-1 gap-8 text-left sm:grid-cols-3 md:gap-[50px]">
          {STATS.map((entry) => (
            <Stat key={entry.description} entry={entry} active={inView} />
          ))}
        </div>
      </div>

      <div className={cn(GUTTER, "mx-auto mt-20 max-w-[1260px]")}>
        <p className={cn(EYEBROW, "mb-6")}>Who sits where</p>
        <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {TABLE.map((seat, i) => (
            <li key={seat.id} className="border-t border-[#18161B]/15 pt-4">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-[#18161B]">
                  {seat.name}
                </h3>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px]",
                    seat.engine === "code"
                      ? "bg-[#18161B] text-white"
                      : "border border-[#18161B]/25 text-[#18161B]/80",
                  )}
                >
                  {seat.engine === "code" ? "Code" : "Model"}
                </span>
              </div>
              <p className="mt-1 text-[15px] text-[#18161B]/70">{seat.role}</p>
              <p className="mt-3 text-[13px] leading-snug text-[#18161B]/70 italic">
                {seat.epigram}
              </p>
              <span
                aria-hidden
                className="mt-3 block font-(family-name:--font-landing-mono) text-[11px] text-[#18161B]/45"
              >
                {String(i + 1).padStart(2, "0")}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="h-[100px] md:h-[160px]" />
      <CurvedDivider fill="#ffffff" />
    </section>
  );
}
