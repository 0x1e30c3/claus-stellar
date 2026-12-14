"use client";

import { Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Cta, prefersReducedMotion, SECTION } from "./kit";

const SPOTLIGHT_R = 260;
const GRID_CELL = 48;
const STAGGER_EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

/** The painting the hero is built on. One frame, shown twice: drained at
 *  rest, in full colour wherever the cursor is. */
const HERO_IMAGE = "/landing/split.jpg";

const NAV: { label: string; target: string }[] = [
  { label: "Why Claus", target: SECTION.features },
  { label: "Your balance", target: SECTION.balance },
  { label: "Cash out", target: SECTION.cashout },
  { label: "Grow", target: SECTION.grow },
  { label: "App", target: SECTION.app },
  { label: "How it works", target: SECTION.how },
  { label: "The table", target: SECTION.table },
  { label: "FAQ", target: SECTION.faq },
];

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });
}

/**
 * A layer masked by a soft radial spotlight that trails the cursor. The
 * mask is drawn once on a canvas; only its position moves per frame.
 */
function RevealLayer({ image }: { image: string }) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = layerRef.current;
    if (!el || prefersReducedMotion()) return;

    const size = SPOTLIGHT_R * 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const g = ctx.createRadialGradient(
      SPOTLIGHT_R,
      SPOTLIGHT_R,
      0,
      SPOTLIGHT_R,
      SPOTLIGHT_R,
      SPOTLIGHT_R,
    );
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,255,255,1)");
    g.addColorStop(0.6, "rgba(255,255,255,0.75)");
    g.addColorStop(0.75, "rgba(255,255,255,0.4)");
    g.addColorStop(0.88, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const maskUrl = `url(${canvas.toDataURL()})`;
    el.style.setProperty("mask-image", maskUrl);
    el.style.setProperty("-webkit-mask-image", maskUrl);
    el.style.setProperty("mask-repeat", "no-repeat");
    el.style.setProperty("-webkit-mask-repeat", "no-repeat");

    // Start far offscreen so nothing is revealed until the cursor moves.
    const mouse = { x: -SPOTLIGHT_R * 4, y: -SPOTLIGHT_R * 4 };
    const smooth = { ...mouse };
    let raf = 0;
    const onMove = (e: globalThis.MouseEvent) => {
      const rect = el.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    };
    const tick = () => {
      smooth.x += (mouse.x - smooth.x) * 0.1;
      smooth.y += (mouse.y - smooth.y) * 0.1;
      const pos = `${smooth.x - SPOTLIGHT_R}px ${smooth.y - SPOTLIGHT_R}px`;
      el.style.setProperty("mask-position", pos);
      el.style.setProperty("-webkit-mask-position", pos);
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("mousemove", onMove);
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={layerRef}
      aria-hidden
      className="absolute inset-0 bg-cover bg-center"
      style={{
        backgroundImage: `url(${image})`,
        // Hidden until the mask is in place, so a reduced-motion visitor
        // sees the calm frame rather than the colour one everywhere.
        maskImage: "linear-gradient(transparent, transparent)",
        WebkitMaskImage: "linear-gradient(transparent, transparent)",
      }}
    />
  );
}

export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const patternRef = useRef<SVGPatternElement>(null);

  // The grid drifts a few pixels against the cursor: depth, not motion.
  useEffect(() => {
    const section = sectionRef.current;
    const pattern = patternRef.current;
    if (!section || !pattern || prefersReducedMotion()) return;
    const target = { x: 0, y: 0 };
    const offset = { x: 0, y: 0 };
    let raf = 0;
    const onMove = (e: globalThis.MouseEvent) => {
      const rect = section.getBoundingClientRect();
      target.x = ((e.clientX - rect.left) / rect.width - 0.5) * 16;
      target.y = ((e.clientY - rect.top) / rect.height - 0.5) * 16;
    };
    const tick = () => {
      offset.x += (target.x - offset.x) * 0.06;
      offset.y += (target.y - offset.y) * 0.06;
      pattern.setAttribute("x", String(offset.x));
      pattern.setAttribute("y", String(offset.y));
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("mousemove", onMove);
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="relative isolate h-svh min-h-[560px] w-full overflow-clip bg-[#0A0B11]"
    >
      <div
        aria-hidden
        className="anim-fade absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${HERO_IMAGE})`,
          filter: "grayscale(0.85) brightness(0.55)",
          animationDelay: "0.1s",
        }}
      />
      <RevealLayer image={HERO_IMAGE} />

      <svg
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
        style={{ opacity: 0.1 }}
      >
        <defs>
          <pattern
            ref={patternRef}
            id="hero-grid"
            width={GRID_CELL}
            height={GRID_CELL}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${GRID_CELL} 0 L 0 0 0 ${GRID_CELL}`}
              fill="none"
              stroke="#94a3b8"
              strokeWidth="0.5"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#hero-grid)" />
      </svg>

      <div className="absolute inset-x-0 bottom-0 z-10 h-72 bg-linear-to-t from-[#0A0B11] via-[#0A0B11]/60 to-transparent" />

      <div className="absolute inset-x-0 bottom-0 z-20 grid gap-10 px-6 pb-20 sm:px-10 sm:pb-24 md:grid-cols-12 md:items-end md:px-14 md:pb-36">
        <div className="md:col-span-7 lg:col-span-8">
          <p
            className="anim-stagger mb-6 text-[11px] uppercase tracking-[0.2em] text-white/60"
            style={{ animationDelay: "0.35s" }}
          >
            USDC on Stellar · testnet
          </p>
          <h1
            className="anim-stagger font-light text-white"
            style={{
              animationDelay: "0.5s",
              fontSize: "clamp(2.2rem, 6.5vw, 5rem)",
              lineHeight: 0.95,
              letterSpacing: "-0.03em",
            }}
          >
            Get Paid Once.
            <br />
            Split On Arrival.
          </h1>
        </div>
        <div
          className="anim-stagger md:col-span-5 lg:col-span-4"
          style={{ animationDelay: "0.85s" }}
        >
          <p className="max-w-md text-[15px] leading-relaxed text-white/75 sm:text-base">
            A @username, payment links, invoices and a checkout for your own
            site. Your customer pays in USDC from their own wallet, and the
            money lands already divided: tax set aside, savings put away,
            partners paid, the rest yours.
          </p>
          <div className="mt-7">
            <Cta tone="light" />
          </div>
        </div>
      </div>
    </section>
  );
}

export function Nav() {
  const [menuOpen, setMenuOpen] = useState(false);
  // Over the photograph the chrome is white; once the paper scrolls under
  // it, it turns to ink.
  const [overPaper, setOverPaper] = useState(false);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      setOverPaper(window.scrollY > window.innerHeight - 72);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const d = overPaper && !menuOpen;
  const go = (target: string) => (e: MouseEvent) => {
    e.preventDefault();
    setMenuOpen(false);
    requestAnimationFrame(() => scrollToSection(target));
  };

  return (
    <>
      <button
        type="button"
        aria-label="Close menu"
        tabIndex={menuOpen ? 0 : -1}
        className={cn(
          "fixed inset-0 z-[54] bg-black/60 backdrop-blur-sm transition-opacity duration-300 lg:hidden",
          menuOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setMenuOpen(false)}
      />
      <div
        className={cn(
          "fixed inset-x-0 top-0 z-[55] bg-[#0A0B11]/[0.98] px-5 pt-20 pb-8 transition-transform duration-500 lg:hidden",
          menuOpen ? "translate-y-0" : "-translate-y-full",
        )}
        style={{ transitionTimingFunction: STAGGER_EASE }}
      >
        <nav aria-label="Sections" className="flex flex-col">
          {NAV.map((item) => (
            <a
              key={item.target}
              href={`#${item.target}`}
              onClick={go(item.target)}
              className="py-3 text-lg text-white/80 hover:text-white"
            >
              {item.label}
            </a>
          ))}
          <Link
            href="/docs"
            className="py-3 text-lg text-white/80 hover:text-white"
          >
            Docs
          </Link>
          <div className="mt-6">
            <Cta tone="light" />
          </div>
        </nav>
      </div>

      <header
        className={cn(
          "fixed inset-x-0 top-0 z-[60] flex items-center justify-between px-5 py-4 transition-colors duration-500 sm:px-8 sm:py-5 md:px-10",
          d && "bg-[#F4F0ED]/80 backdrop-blur-md",
        )}
      >
        <Link
          href="/"
          aria-label="Claus home"
          className="flex items-center gap-2.5"
        >
          <Image
            src={d ? "/assets/claus.svg" : "/assets/claus-white.svg"}
            alt=""
            width={24}
            height={24}
            priority
          />
          <span
            className={cn(
              "text-sm font-medium uppercase tracking-wide transition-colors duration-500",
              d ? "text-[#18161B]" : "text-white",
            )}
          >
            Claus
          </span>
        </Link>

        <nav
          aria-label="Sections"
          // Eight links fit on one line from lg; below that the menu holds them,
          // because an absolutely centred nav is only half the bar wide and
          // wraps every two-word label onto two lines.
          className="absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap lg:flex"
        >
          {NAV.map((item) => (
            <a
              key={item.target}
              href={`#${item.target}`}
              onClick={go(item.target)}
              className={cn(
                "rounded-full px-3 py-2 text-sm transition-colors duration-500 xl:px-4",
                d
                  ? "text-[#18161B]/70 hover:text-[#18161B]"
                  : "text-white/75 hover:text-white",
              )}
            >
              {item.label}
            </a>
          ))}
          <Link
            href="/docs"
            className={cn(
              "rounded-full px-3 py-2 text-sm transition-colors duration-500 xl:px-4",
              d
                ? "text-[#18161B]/70 hover:text-[#18161B]"
                : "text-white/75 hover:text-white",
            )}
          >
            Docs
          </Link>
        </nav>

        <div className="hidden md:block">
          <Cta tone={d ? "dark" : "light"} hint={false} />
        </div>

        <button
          type="button"
          className={cn(
            "relative flex h-10 w-10 items-center justify-center transition-colors duration-500 lg:hidden",
            d ? "text-[#18161B]" : "text-white",
          )}
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
        >
          <Menu
            size={22}
            className={cn(
              "absolute transition-all duration-300",
              menuOpen ? "rotate-90 opacity-0" : "opacity-100",
            )}
          />
          <X
            size={22}
            className={cn(
              "absolute transition-all duration-300",
              menuOpen ? "opacity-100" : "-rotate-90 opacity-0",
            )}
          />
        </button>
      </header>
    </>
  );
}
