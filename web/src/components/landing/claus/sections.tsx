"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  EYEBROW,
  GUTTER,
  H2,
  prefersReducedMotion,
  Reveal,
  useInView,
} from "./kit";

/**
 * One ordinary day, start to finish. Each line is something the product
 * does today, so the transcript is a demo rather than a promise.
 */
const TRANSCRIPT: {
  speaker: "you" | "claus";
  text: string;
  emphasis?: boolean;
}[] = [
  { speaker: "you", text: "bill @rina for the logo, $240" },
  { speaker: "claus", text: "sent. she can pay from any Stellar wallet." },
  { speaker: "you", text: "and my tax pot?" },
  { speaker: "claus", text: "10% set aside the moment it lands." },
  { speaker: "you", text: "can an agent pay my designer?" },
  {
    speaker: "claus",
    text: "it can ask. your limits decide.",
    emphasis: true,
  },
];

/**
 * Types the transcript out once, the first time it scrolls into view. A
 * pause before each reply makes it read as a conversation.
 */
function useTypedTranscript(active: boolean) {
  const [typed, setTyped] = useState<string[]>(() => TRANSCRIPT.map(() => ""));
  const [typingIndex, setTypingIndex] = useState(-1);
  const [thinking, setThinking] = useState(false);
  const played = useRef(false);

  useEffect(() => {
    if (!active || played.current) return;
    played.current = true;
    if (prefersReducedMotion()) {
      setTyped(TRANSCRIPT.map((e) => e.text));
      return;
    }

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => timers.push(setTimeout(resolve, ms)));

    void (async () => {
      for (const [i, entry] of TRANSCRIPT.entries()) {
        if (entry.speaker === "claus") {
          setThinking(true);
          await wait(550);
          if (cancelled) return;
          setThinking(false);
        }
        setTypingIndex(i);
        const perChar =
          Math.min(1500, 220 + entry.text.length * 16) / entry.text.length;
        for (let n = 1; n <= entry.text.length; n++) {
          await wait(perChar);
          if (cancelled) return;
          setTyped((prev) => {
            const next = [...prev];
            next[i] = entry.text.slice(0, n);
            return next;
          });
        }
        await wait(280);
      }
      if (!cancelled) setTypingIndex(-1);
    })();

    return () => {
      cancelled = true;
      for (const t of timers) clearTimeout(t);
    };
  }, [active]);

  return { typed, typingIndex, thinking };
}

export function ChatDemo() {
  const [ref, inView] = useInView<HTMLElement>();
  const { typed, typingIndex, thinking } = useTypedTranscript(inView);

  return (
    <section
      ref={ref}
      aria-label="A day with Claus"
      className={cn(GUTTER, "flex min-h-svh items-center py-24")}
    >
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex flex-col gap-4 sm:gap-6">
          {TRANSCRIPT.map((entry, i) => {
            const isYou = entry.speaker === "you";
            const startsRun =
              i === 0 || TRANSCRIPT[i - 1]?.speaker !== entry.speaker;
            const shown = typed[i] ?? "";
            const started = shown.length > 0 || i === typingIndex;
            return (
              <div
                key={entry.text}
                className={cn(
                  "flex flex-col",
                  isYou ? "items-start" : "items-end",
                )}
              >
                {startsRun && (
                  <span
                    className={cn(
                      "mb-2 px-3 text-xs text-[#18161B]/55 transition-opacity duration-300 sm:text-sm",
                      started ? "opacity-100" : "opacity-0",
                    )}
                  >
                    {isYou ? "You:" : "Claus:"}
                  </span>
                )}
                {/* Every bubble is laid out from the start and only faded
                    in, so the section never grows while it types. */}
                <div
                  className={cn(
                    "max-w-full rounded-[1.75rem] px-6 py-3 transition-opacity duration-300 sm:rounded-full sm:px-8 sm:py-4",
                    started ? "opacity-100" : "opacity-0",
                    isYou
                      ? "bg-[#18161B]/[0.06] text-[#18161B]"
                      : "bg-[#18161B] text-[#F4F0ED]",
                  )}
                  style={{
                    fontSize: "clamp(1.05rem, 2.4vw, 1.75rem)",
                    lineHeight: 1.2,
                    letterSpacing: "-0.02em",
                  }}
                >
                  <span
                    className={entry.emphasis ? "font-normal" : "font-light"}
                  >
                    {shown || entry.text}
                  </span>
                  {i === typingIndex && (
                    <span className="ml-1 inline-block h-[0.7em] w-[0.055em] animate-pulse bg-current align-middle" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-10 flex h-3 items-center justify-end gap-1.5 pr-6">
          {thinking &&
            [0, 1, 2].map((d) => (
              <span
                key={d}
                className="h-2 w-2 animate-pulse rounded-full bg-[#18161B]/40"
                style={{ animationDelay: `${d * 0.15}s` }}
              />
            ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Copy in its own column, the painting in the other and flush to the right
 * edge. Two columns rather than an overlap, so the paragraph can never run
 * under the picture whatever the window's width.
 */
export function Split() {
  return (
    <section className="relative overflow-hidden py-16 sm:py-24 md:py-32">
      <div className="grid items-center gap-12 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-16">
        <div className="px-5 sm:px-10 md:pr-0 md:pl-14">
          <Reveal>
            <p className={EYEBROW}>Split rules</p>
          </Reveal>
          <Reveal delay={0.05}>
            <h2 className="mt-5 font-light text-[#18161B]" style={H2}>
              One payment in.
              <br />
              Every pot filled.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="mt-8 max-w-md text-[15px] leading-relaxed text-[#18161B]/70 sm:text-base">
              You write the rules once: a share for tax, a share for savings, a
              fixed amount for a partner. Every payment is divided by them the
              moment it arrives, to the cent, and nothing is left to move by
              hand at the end of the month.
            </p>
          </Reveal>
          <Reveal delay={0.15}>
            <dl className="mt-10 grid max-w-md grid-cols-3 border-t border-[#18161B]/15">
              {[
                ["20%", "Tax"],
                ["10%", "Savings"],
                ["70%", "Yours"],
              ].map(([share, pot]) => (
                <div
                  key={pot}
                  className="border-r border-[#18161B]/15 pt-4 pr-4 last:border-r-0 [&:not(:first-child)]:pl-4"
                >
                  <dt className="text-[13px] text-[#18161B]/70">{pot}</dt>
                  <dd className="mt-1 text-2xl font-light tracking-[-0.02em] text-[#18161B]">
                    {share}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[12px] text-[#18161B]/60">
              An example. The shares are yours to set.
            </p>
          </Reveal>
        </div>
        <div className="px-5 sm:px-10 md:px-0">
          <Image
            src="/landing/arrive.jpg"
            alt="A painted stream of coins being divided between several urns"
            width={1920}
            height={1080}
            sizes="(min-width: 768px) 58vw, 100vw"
            className="w-full rounded-[32px] object-cover md:aspect-[4/3] md:rounded-l-[56px] md:rounded-r-none"
          />
        </div>
      </div>
    </section>
  );
}

/** Full-bleed loop with the copy centred on it. `muted` is also set through
 *  the ref: React does not always reflect the prop, and an unmuted video
 *  is not allowed to autoplay. */
export function Reach() {
  return (
    <section className="relative mx-3 my-16 flex items-center justify-center overflow-hidden rounded-[40px] md:mx-5 md:my-28 md:rounded-[72px]">
      <video
        ref={(el) => {
          if (el) el.muted = true;
        }}
        className="h-[70svh] w-full object-cover md:h-[86svh]"
        poster="/landing/together.jpg"
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
      >
        <source src="/landing/together.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 bg-[#0A0B11]/45" />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
        <Reveal>
          <p className="text-[12px] font-medium uppercase tracking-[0.5px] text-white/70">
            No bank, no card network
          </p>
        </Reveal>
        <Reveal delay={0.08}>
          <h2
            className="mt-4 font-light text-white"
            style={{
              fontSize: "clamp(1.9rem, 5.2vw, 3.75rem)",
              lineHeight: 1,
              letterSpacing: "-0.03em",
            }}
          >
            Any wallet, any country.
            <br />
            Settled in seconds.
          </h2>
        </Reveal>
      </div>
    </section>
  );
}
