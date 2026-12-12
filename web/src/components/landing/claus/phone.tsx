"use client";

import {
  ArrowLeftRight,
  CandlestickChart,
  FileText,
  LayoutGrid,
  Link2,
  type LucideIcon,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import manifest from "@/app/manifest";
import { cn } from "@/lib/utils";
import {
  EYEBROW,
  GUTTER,
  H2,
  prefersReducedMotion,
  Reveal,
  SECTION,
  useInView,
} from "./kit";

// Claus on a phone, drawn rather than photographed. Every part of the screen
// comes from the app itself: the icon is the installed icon, the long-press
// menu is the manifest's own shortcuts, and the offline screen repeats
// public/offline.html word for word (`test/landingPhone.test.ts` reads both).
// The one screen with figures on it says that they are an example.

export const OFFLINE_TITLE = "You're offline";
export const OFFLINE_NOTE =
  "Already signed a payment in your wallet? It may have gone through. When you're back, check Transactions before you sign it again.";

const SHORTCUT_ICON: Record<string, LucideIcon> = {
  Invoices: FileText,
  Links: Link2,
  Transactions: ArrowLeftRight,
  Markets: CandlestickChart,
};

const SHORTCUTS = (manifest().shortcuts ?? []).map((s) => ({
  name: s.name,
  Icon: SHORTCUT_ICON[s.name] ?? LayoutGrid,
}));

type Scene = "home" | "hold" | "open" | "offline";

const STEPS: { scene: Scene; title: string; body: string }[] = [
  {
    scene: "home",
    title: "Add it to your home screen",
    body: "In Chrome, tap Install Claus on your Overview. In Safari, tap Share, then Add to Home Screen. No store, no download to wait for.",
  },
  {
    scene: "hold",
    title: "Long press for a shortcut",
    body: `${SHORTCUTS.map((s) => s.name)
      .join(", ")
      .replace(/, ([^,]*)$/, " and $1")}, one press from the icon.`,
  },
  {
    scene: "open",
    title: "Full screen, in your colours",
    body: "No browser bar around it. The status bar follows the light or dark mode you picked in the dashboard.",
  },
  {
    scene: "offline",
    title: "Nothing of yours kept on the phone",
    body: "Your balance is read live, every time. Offline, Claus says so and waits. It never shows a number it cannot check.",
  },
];

const ADVANCE_MS = 3600;

export function Pocket() {
  const [ref, inView] = useInView<HTMLDivElement>(0.3);
  const [at, setAt] = useState(0);
  // Turning by itself stops the moment someone chooses a step: a page that
  // keeps moving after you have asked it something is not listening.
  const [auto, setAuto] = useState(true);

  useEffect(() => {
    if (!inView || !auto || prefersReducedMotion()) return;
    const timer = setInterval(
      () => setAt((i) => (i + 1) % STEPS.length),
      ADVANCE_MS,
    );
    return () => clearInterval(timer);
  }, [inView, auto]);

  const scene = STEPS[at].scene;

  return (
    <section
      id={SECTION.app}
      aria-labelledby="pocket-title"
      className={cn(GUTTER, "scroll-mt-24 py-20 md:py-32")}
    >
      {/* Three blocks, not two columns: on a phone the picture sits between
          the words and the steps, so the step someone taps changes a screen
          they can see. From md the picture takes its own column. */}
      <div className="mx-auto grid max-w-6xl gap-y-12 md:grid-cols-[1fr_auto] md:grid-rows-[auto_1fr] md:gap-x-20 md:gap-y-0">
        <div className="max-w-xl md:col-start-1 md:row-start-1">
          <Reveal>
            <p className={EYEBROW}>On your phone</p>
            <h2
              id="pocket-title"
              className="mt-5 font-light text-[#18161B]"
              style={H2}
            >
              An app, without
              <br />
              the app store.
            </h2>
          </Reveal>
          <Reveal delay={0.08}>
            <p className="mt-7 text-[15px] leading-relaxed text-[#18161B]/70 sm:text-base">
              Claus installs straight from your browser, on Android, iPhone and
              desktop. It opens like any other app and updates itself the next
              time you open it.
            </p>
          </Reveal>
        </div>

        <div className="max-w-xl md:col-start-1 md:row-start-2">
          <ol className="border-t border-[#18161B]/10 md:mt-10">
            {STEPS.map((s, i) => {
              const on = i === at;
              return (
                <li key={s.scene} className="border-b border-[#18161B]/10">
                  <button
                    type="button"
                    aria-current={on ? "step" : undefined}
                    onClick={() => {
                      setAuto(false);
                      setAt(i);
                    }}
                    className="group flex w-full items-start gap-4 py-5 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#18161B]"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums transition-colors duration-300",
                        on
                          ? "bg-[#18161B] text-white"
                          : "border border-[#18161B]/25 text-[#18161B]/65",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-[15px] font-medium transition-colors",
                          on ? "text-[#18161B]" : "text-[#18161B]/70",
                        )}
                      >
                        {s.title}
                      </span>
                      <span
                        className={cn(
                          "grid transition-[grid-template-rows,opacity] duration-500",
                          on
                            ? "grid-rows-[1fr] opacity-100"
                            : "grid-rows-[0fr] opacity-0",
                        )}
                      >
                        <span className="overflow-hidden">
                          <span className="block pt-2 text-[14px] leading-relaxed text-[#18161B]/70">
                            {s.body}
                          </span>
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <p className="mt-8 text-[13px] leading-relaxed text-[#18161B]/60">
            <span className="text-[#18161B]">1 page</span> is stored on your
            phone, and it is the one that says you are offline. Check it in{" "}
            <code className="font-(family-name:--font-landing-mono) text-[12px]">
              public/sw.js
            </code>
            .
          </p>
        </div>

        <div
          ref={ref}
          className="flex justify-center md:col-start-2 md:row-span-2 md:row-start-1 md:self-center"
        >
          <Phone scene={scene} />
        </div>
      </div>
    </section>
  );
}

/** A phone, drawn: the frame, the island, the status bar, one scene. */
function Phone({ scene }: { scene: Scene }) {
  const dark = scene === "open";
  return (
    <figure
      aria-label={`A phone showing Claus: ${STEPS.find((s) => s.scene === scene)?.title}`}
      className="relative w-[272px] shrink-0 sm:w-[300px]"
    >
      <div className="rounded-[50px] bg-[#18161B] p-[11px] shadow-[0_40px_80px_-30px_rgba(24,22,27,0.45)]">
        <div
          className={cn(
            "relative aspect-[9/19.5] overflow-hidden rounded-[40px] transition-colors duration-700",
            dark ? "bg-[#20261a]" : "bg-[#f5f3ea]",
          )}
        >
          <div
            aria-hidden
            className="absolute top-2.5 left-1/2 z-30 h-[26px] w-[92px] -translate-x-1/2 rounded-full bg-black"
          />
          <StatusBar light={dark} />
          <Layer on={scene === "home" || scene === "hold"}>
            <HomeScreen holding={scene === "hold"} />
          </Layer>
          <Layer on={scene === "open"}>
            <OpenApp />
          </Layer>
          <Layer on={scene === "offline"}>
            <Offline />
          </Layer>
        </div>
      </div>
    </figure>
  );
}

function Layer({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <div
      aria-hidden={!on}
      className={cn(
        "absolute inset-0 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]",
        on
          ? "scale-100 opacity-100"
          : "pointer-events-none scale-[0.97] opacity-0",
      )}
    >
      {children}
    </div>
  );
}

function StatusBar({ light }: { light: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "absolute inset-x-0 top-0 z-20 flex h-12 items-center justify-between px-7 pt-1 text-[12px] font-semibold transition-colors duration-700",
        light ? "text-[#f5f3ea]" : "text-[#18161B]",
      )}
    >
      <span className="tabular-nums">9:41</span>
      <span className="flex items-center gap-1">
        <span className="flex items-end gap-[2px]">
          {[4, 6, 8, 10].map((h) => (
            <span
              key={h}
              className="w-[3px] rounded-[1px] bg-current"
              style={{ height: h }}
            />
          ))}
        </span>
        <span className="ml-1 h-[10px] w-[20px] rounded-[3px] border border-current p-[1.5px]">
          <span className="block h-full w-3/4 rounded-[1px] bg-current" />
        </span>
      </span>
    </div>
  );
}

/**
 * A home screen with Claus on it. The other icons are blank tiles on
 * purpose: they stand for whatever else is on your phone, and drawing real
 * apps there would be borrowing someone else's brand.
 */
function HomeScreen({ holding }: { holding: boolean }) {
  const tiles = Array.from({ length: 15 }, (_, i) => i);
  const claus = 6;
  return (
    <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,#ffffff_0%,#efeadf_60%,#e4ddcf_100%)] px-5 pt-16">
      <div className="grid grid-cols-4 gap-x-3 gap-y-4">
        {tiles.map((i) =>
          i === claus ? (
            <span
              key={i}
              className="relative z-10 flex flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "aspect-square w-full overflow-hidden rounded-[14px] shadow-sm transition-transform duration-500",
                  holding && "scale-110 shadow-lg",
                )}
              >
                {/* biome-ignore lint/performance/noImgElement: the installed icon itself, tiny and static */}
                <img
                  src="/pwa/icon-192.png"
                  alt=""
                  width={192}
                  height={192}
                  className="size-full [image-rendering:pixelated]"
                />
              </span>
              <span className="text-[9px] leading-[5px] font-medium text-[#18161B]">
                Claus
              </span>
              <Shortcuts on={holding} />
            </span>
          ) : (
            <span
              key={i}
              className={cn(
                "flex flex-col items-center gap-1 transition-[filter,opacity] duration-500",
                holding && "opacity-50 blur-[2px]",
              )}
            >
              <span className="aspect-square w-full rounded-[14px] bg-[#18161B]/[0.07]" />
              <span className="h-[5px] w-3/5 rounded-full bg-[#18161B]/10" />
            </span>
          ),
        )}
      </div>

      <div
        className={cn(
          "absolute inset-x-4 bottom-4 flex justify-around rounded-[26px] bg-white/55 px-3 py-3 backdrop-blur transition-[filter,opacity] duration-500",
          holding && "opacity-50 blur-[2px]",
        )}
      >
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="size-11 rounded-[14px] bg-[#18161B]/[0.07]"
          />
        ))}
      </div>
    </div>
  );
}

/** The manifest's shortcuts, as the long-press menu shows them. */
function Shortcuts({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "absolute top-[calc(100%+6px)] left-1/2 z-10 w-[176px] -translate-x-1/2 origin-top overflow-hidden rounded-2xl bg-white/95 text-left shadow-[0_20px_40px_-12px_rgba(24,22,27,0.35)] backdrop-blur transition-[opacity,transform] duration-500",
        on ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0",
      )}
    >
      {SHORTCUTS.map(({ name, Icon }) => (
        <span
          key={name}
          className="flex items-center justify-between border-b border-[#18161B]/[0.06] px-3.5 py-2.5 text-[12px] text-[#18161B] last:border-0"
        >
          {name}
          <Icon className="size-3.5 text-[#18161B]/60" aria-hidden />
        </span>
      ))}
    </span>
  );
}

/**
 * The app open full screen, in dark mode: no browser bar, and the status
 * bar the same colour as the page. The figures are an example and the
 * screen says so, like every other picture of an amount on this page.
 */
function OpenApp() {
  const ink = "text-[#f5f3ea]";
  return (
    <div className={cn("absolute inset-0 flex flex-col px-4 pt-14", ink)}>
      <div className="flex items-center justify-between px-1">
        <span className="text-[13px] font-medium">@you</span>
        <span className="rounded-full border border-[#f5f3ea]/25 px-2 py-0.5 text-[9px] tracking-[0.14em] uppercase text-[#f5f3ea]/70">
          Example
        </span>
      </div>
      <div className="mt-4 border border-[#f5f3ea]/12 bg-[#262b1c] p-4">
        <p className="text-[9px] tracking-[0.16em] text-[#f5f3ea]/65 uppercase">
          Yours to spend
        </p>
        <p className="mt-2 text-[30px] leading-none font-light tracking-[-0.03em] tabular-nums">
          $352.35
        </p>
        <p className="mt-2 text-[10px] text-[#f5f3ea]/65">
          Of $486.00 paid, after 12.5% tax and 15% savings
        </p>
      </div>
      <div className="grid grid-cols-2 border-x border-b border-[#f5f3ea]/12 bg-[#262b1c]">
        {[
          ["Tax", "$60.75"],
          ["Savings", "$72.90"],
        ].map(([k, v]) => (
          <div key={k} className="border-[#f5f3ea]/12 p-3 first:border-r">
            <p className="text-[9px] tracking-[0.16em] text-[#f5f3ea]/65 uppercase">
              {k}
            </p>
            <p className="mt-1.5 text-[16px] font-light tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex-1 space-y-px">
        {[
          ["INV-014", "Paid", "$120.00"],
          ["Link · coffee", "Paid", "$4.50"],
          ["INV-015", "Open", "$250.00"],
        ].map(([n, s, v]) => (
          <div
            key={n}
            className="flex items-center justify-between bg-[#262b1c] px-3 py-2.5 text-[11px]"
          >
            <span>{n}</span>
            <span className="flex items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-1.5 text-[8px] tracking-[0.1em] uppercase",
                  s === "Paid"
                    ? "bg-[#f5f3ea] text-[#20261a]"
                    : "border border-[#f5f3ea]/40",
                )}
              >
                {s}
              </span>
              <span className="tabular-nums">{v}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="-mx-4 flex justify-around border-t border-[#f5f3ea]/12 px-2 pt-2.5 pb-6 text-[8px] text-[#f5f3ea]/70">
        {(
          [
            ["Overview", LayoutGrid],
            ["Links", Link2],
            ["Invoices", FileText],
            ["Markets", CandlestickChart],
          ] as const
        ).map(([label, Icon], i) => (
          <span
            key={label}
            className={cn(
              "flex flex-col items-center gap-1",
              i === 0 && "text-[#f5f3ea]",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** public/offline.html, in miniature, with its own words. */
function Offline() {
  return (
    <div className="absolute inset-0 flex flex-col justify-center px-6 text-[#20261a]">
      {/* biome-ignore lint/performance/noImgElement: the same mascot the offline page draws */}
      <img
        src="/icon.svg"
        alt=""
        width={44}
        height={44}
        className="size-11 [image-rendering:pixelated]"
      />
      <p className="mt-4 flex items-center gap-2 text-[22px] font-normal tracking-[-0.03em]">
        {OFFLINE_TITLE}
        <WifiOff className="size-4 text-[#20261a]/55" aria-hidden />
      </p>
      <p className="mt-2 text-[11px] leading-relaxed text-[#5f6352]">
        Nothing here is stored on this device, so Claus needs a connection to
        show your balance.
      </p>
      <span className="mt-4 self-start rounded-full bg-[#20261a] px-4 py-2 text-[11px] font-semibold text-[#f5f3ea]">
        Try again
      </span>
      <p className="mt-6 border-t border-[#d9d6c8] pt-4 text-[10px] leading-relaxed text-[#5f6352]">
        {OFFLINE_NOTE}
      </p>
    </div>
  );
}
