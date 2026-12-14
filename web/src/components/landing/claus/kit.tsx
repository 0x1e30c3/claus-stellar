"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { isDemoOwner, publicDemo } from "@/lib/demo";
import { cn } from "@/lib/utils";
import { useSession } from "../../SessionProvider";

// Shared pieces of the landing: one warm paper ground, one near-black ink,
// light type set tight, hairline rules. Colours are named here once so the
// sections cannot drift apart.
export const INK = "#18161B";
export const PAPER = "#F4F0ED";
export const NIGHT = "#0A0B11";

export const GUTTER = "px-5 sm:px-10 md:px-14";
export const EYEBROW =
  "text-[11px] uppercase tracking-[0.2em] text-[#18161B]/55";

/** The display size every section headline uses. */
export const H2: CSSProperties = {
  fontSize: "clamp(2.1rem, 6vw, 4.25rem)",
  lineHeight: 0.98,
  letterSpacing: "-0.03em",
};

export const SECTION = {
  features: "features",
  balance: "balance",
  cashout: "cash-out",
  grow: "grow",
  app: "app",
  how: "how",
  table: "table",
  faq: "faq",
} as const;

export function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** One-shot in-view flag: once true it stays true, so nothing replays. */
export function useInView<T extends HTMLElement>(
  threshold = 0.15,
): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return [ref, inView];
}

export function Reveal({
  delay = 0,
  className = "",
  children,
}: {
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={cn(inView ? "anim-stagger" : "opacity-0", className)}
      style={{ animationDelay: `${delay}s` }}
    >
      {children}
    </div>
  );
}

/** Softens the seam between two grounds: filled with the colour *below*. */
export function CurvedDivider({ fill }: { fill: string }) {
  return (
    <div aria-hidden className="-mb-px w-full leading-[0]">
      <svg
        viewBox="0 0 1440 100"
        preserveAspectRatio="none"
        className="block h-[56px] w-full md:h-[100px]"
        role="presentation"
      >
        <path d="M0,64 C480,0 960,0 1440,64 L1440,100 L0,100 Z" fill={fill} />
      </svg>
    </div>
  );
}

/**
 * The one call to action: into the app, however far along you are. It is
 * the same session logic the app uses, so a returning owner is offered
 * their own account rather than a sign-up.
 */
export function Cta({
  tone = "dark",
  hint = true,
  center = false,
  className,
}: {
  /** dark: ink pill on paper. light: white pill on a photograph. */
  tone?: "dark" | "light";
  /** Say so under the button when sign-in never loads. Off in the header,
   *  where a paragraph would push the bar open; the page's other buttons
   *  still say it. */
  hint?: boolean;
  center?: boolean;
  className?: string;
}) {
  const { authenticated, connecting, sessionReady, username, signIn } =
    useSession();
  // Sign-in lives behind a provider that has to load first. If it never
  // does, say so: a button that silently does nothing is worse.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (sessionReady) return setStalled(false);
    const timer = setTimeout(() => setStalled(true), 8000);
    return () => clearTimeout(timer);
  }, [sessionReady]);

  const label = connecting
    ? "Signing in…"
    : publicDemo()
      ? "Try the demo"
      : authenticated
        ? username
          ? `Open @${username}`
          : "Open the app"
        : "Get started";

  const shell = cn(
    "group inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-colors duration-500 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
    tone === "dark"
      ? "bg-[#18161B] text-white focus-visible:ring-[#18161B]"
      : "bg-white text-[#18161B] focus-visible:ring-white",
    className,
  );
  const body = (
    <>
      {label}
      <ArrowRight
        className="size-3.5 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </>
  );

  // A demo visitor counts as authenticated, so without the extra link the
  // owner of the deployment could never reach their own account from here.
  const inDemo = Boolean(username && isDemoOwner(username));

  if (authenticated)
    return (
      <span className="inline-flex items-center gap-4">
        <Link href="/dashboard" className={shell}>
          {body}
        </Link>
        {inDemo ? (
          <button
            type="button"
            onClick={() => signIn()}
            className={cn(
              "text-sm underline-offset-4 hover:underline",
              tone === "dark" ? "text-[#18161B]/70" : "text-white/80",
            )}
          >
            Sign in
          </button>
        ) : null}
      </span>
    );

  return (
    <span
      className={cn(
        "inline-grid gap-2",
        center ? "justify-items-center text-center" : "justify-items-start",
      )}
    >
      <button
        type="button"
        onClick={() => signIn()}
        className={shell}
        aria-describedby={stalled && hint ? "sign-in-stalled" : undefined}
      >
        {body}
      </button>
      {stalled && hint ? (
        <span
          id="sign-in-stalled"
          className={cn(
            "max-w-64 text-xs",
            tone === "dark" ? "text-[#18161B]/60" : "text-white/70",
          )}
        >
          Sign-in has not loaded. If this is your deployment, check
          NEXT_PUBLIC_PRIVY_APP_ID.
        </span>
      ) : null}
    </span>
  );
}
