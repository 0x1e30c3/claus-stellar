"use client";

import { BookOpen, LogOut, Moon, PanelLeft, Sun } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { connectWallet } from "@/features/payments/stellar/wallet";
import { isDemoOwner } from "@/lib/demo";
import { trpc } from "@/trpc/react";
import { WalletProvider, short, useConnectedWallet } from "./screens/stellarRound";
import { navFor } from "../../features/account/accountType";
import { SETTINGS_PATH } from "../../lib/auth-routes";
import { cn } from "../../lib/utils";
import { useSession } from "../SessionProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { AdvisorLauncher } from "./AdvisorLauncher";
import { useDashboardMode } from "./DashboardBackground";
import { DemoBanner } from "./DemoBanner";
import { groupNav, NAV_ITEMS, type NavItem } from "./navItems";
import { dashFocus, dashIconButton } from "./styles";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function LogoMark() {
  return (
    <>
      <Image
        src="/assets/claus.svg"
        alt=""
        width={28}
        height={28}
        className="dash-logo-light size-7"
      />
      <Image
        src="/assets/claus-white.svg"
        alt=""
        width={28}
        height={28}
        className="dash-logo-dark size-7"
      />
    </>
  );
}

export function DashboardShell({
  children,
  contentClassName,
  navigation = false,
}: {
  children: ReactNode;
  contentClassName?: string;
  navigation?: boolean;
}) {
  const pathname = usePathname();

  if (!navigation) {
    return (
      <div className="relative min-h-svh overflow-x-clip pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
        <main
          id="main-content"
          className={cn(
            "relative isolate mx-auto w-full max-w-7xl px-(--dashboard-gutter) py-5 sm:py-6 lg:py-7",
            contentClassName,
          )}
        >
          {children}
        </main>
      </div>
    );
  }

  return (
    <WalletProvider>
      <DashboardNavLayout
        pathname={pathname}
        contentClassName={contentClassName}
      >
        {children}
      </DashboardNavLayout>
    </WalletProvider>
  );
}

function DashboardNavLayout({
  children,
  pathname,
  contentClassName,
}: {
  children: ReactNode;
  pathname: string;
  contentClassName?: string;
}) {
  const { accountType, username } = useSession();
  const items = navFor(accountType, NAV_ITEMS);
  const mainItems = items.filter((item) => item.href !== SETTINGS_PATH);
  const footerItems = items.filter((item) => item.href === SETTINGS_PATH);
  // Hidden pages stay reachable (Settings links them), so title them too.
  const current =
    NAV_ITEMS.find((item) => isActive(pathname, item.href))?.label ??
    "Overview";

  return (
    // A column, so the demo band can run the whole width above the rail
    // rather than starting where the content does. A band that stops short
    // of the edge reads as part of the page it sits on.
    <div className="relative flex min-h-svh flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <DemoBanner />
      <div className="flex min-h-0 flex-1">
        <Sidebar pathname={pathname} items={mainItems} footer={footerItems} />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center justify-between gap-4 px-(--dashboard-gutter) lg:pr-10 lg:pl-6">
            <div className="flex items-center gap-3">
              <Link
                href="/"
                aria-label="Claus home"
                className={cn(
                  "rounded-(--dash-radius-sm) lg:hidden",
                  dashFocus,
                )}
              >
                <LogoMark />
              </Link>
              <span className="dashboard-tile-title">{current}</span>
            </div>
            <div className="flex items-center gap-2">
              <WalletHeaderButton />
              <NetworkBadge />
              <ModeToggle />
              <AccountMenu />
            </div>
          </header>

          <main
            id="main-content"
            className={cn(
              "relative isolate mx-auto w-full max-w-6xl px-(--dashboard-gutter) pt-4 pb-28 lg:pr-10 lg:pb-16 lg:pl-6",
              contentClassName,
            )}
          >
            {children}
          </main>
        </div>
      </div>

      <div className="fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-40 rounded-(--dash-radius) border border-(--dash-line-solid) bg-(--dash-surface) lg:hidden">
        <MobileTabs pathname={pathname} items={items} />
      </div>
      {username ? <AdvisorLauncher /> : null}
    </div>
  );
}

function WalletHeaderButton() {
  const status = trpc.stellar.status.useQuery(undefined, { retry: false });
  const { connectedAddress, setConnectedAddress } = useConnectedWallet();
  const [connecting, setConnecting] = useState(false);

  if (!status.data?.configured) return null;
  const network = status.data.network ?? "testnet";
  const activeAddress = status.data.activated?.address ?? connectedAddress;

  const onConnect = async () => {
    setConnecting(true);
    try {
      const addr = await connectWallet(network);
      setConnectedAddress(addr);
    } catch {
      // User closed wallet chooser or extension rejected; ignore silently in header.
    } finally {
      setConnecting(false);
    }
  };

  if (activeAddress) {
    return (
      <button
        type="button"
        onClick={status.data.activated ? undefined : onConnect}
        title={
          status.data.activated
            ? `Rail wallet: ${activeAddress}`
            : `Connected: ${activeAddress} (click to switch)`
        }
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-(--dash-line-strong) bg-(--dash-surface) px-2.5 py-1 font-mono text-[11px] font-medium text-(--dash-fg)",
          status.data.activated ? "cursor-default" : "hover:bg-(--dash-tint)",
          dashFocus,
        )}
      >
        <span
          className="size-1.5 rounded-full bg-emerald-500"
          aria-hidden="true"
        />
        {short(activeAddress)}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onConnect}
      disabled={connecting}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-(--dash-line-strong) bg-(--dash-surface) px-3 py-1 text-xs font-medium text-(--dash-fg) transition-colors hover:bg-(--dash-tint) disabled:opacity-60",
        dashFocus,
      )}
    >
      {connecting ? "Connecting…" : "Connect wallet"}
    </button>
  );
}

function NetworkBadge() {
  const status = trpc.stellar.status.useQuery(undefined, { retry: false });
  if (status.data?.network !== "testnet") return null;

  return (
    <div className="group relative flex items-center">
      <span
        tabIndex={0}
        aria-label="Testnet — Mainnet coming soon"
        className="inline-flex cursor-default items-center gap-1.5 rounded-full border border-(--dash-line-strong) bg-(--dash-surface) px-2.5 py-1 text-[11px] font-semibold tracking-[0.08em] text-(--dash-ash) uppercase"
      >
        <span
          className="size-1.5 rounded-full bg-amber-500"
          aria-hidden="true"
        />
        Testnet
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-full right-0 z-50 mt-2 whitespace-nowrap rounded-(--dash-radius-sm) border border-(--dash-line-solid) bg-(--dash-fg) px-2.5 py-1.5 text-xs font-medium text-(--dash-surface) opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        Mainnet coming soon
      </span>
    </div>
  );
}

// The panel eases like a drawer, and remembers whether it was folded.
const PANEL_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const FOLDED_KEY = "claus:sidebar-folded";

/** Labels leave at once and arrive late, so text never outlives the panel. */
function labelClass(folded: boolean) {
  return cn(
    "whitespace-nowrap transition-[opacity,translate] duration-[180ms] ease-out motion-reduce:transition-none",
    folded
      ? "pointer-events-none w-0 -translate-x-1 overflow-hidden opacity-0"
      : "translate-x-0 opacity-100 delay-[90ms]",
  );
}

const ITEM = cn(
  "flex h-10 w-full items-center gap-3 rounded-(--dash-radius-sm) px-3 text-sm transition-colors",
  dashFocus,
);
const ITEM_IDLE =
  "text-(--dash-ash) hover:bg-(--dash-tint) hover:text-(--dash-fg)";
const ITEM_ACTIVE = "bg-(--dash-fg) font-medium text-(--dash-surface)";

function Sidebar({
  pathname,
  items,
  footer,
}: {
  pathname: string;
  items: readonly NavItem[];
  footer: readonly NavItem[];
}) {
  const { username, disconnect } = useSession();
  // Open on first paint, then whatever was chosen last: reading storage
  // during render would differ between the server and the browser.
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    setFolded(window.localStorage.getItem(FOLDED_KEY) === "1");
  }, []);
  const toggle = () =>
    setFolded((was) => {
      window.localStorage.setItem(FOLDED_KEY, was ? "0" : "1");
      return !was;
    });
  const label = labelClass(folded);
  const demo = Boolean(username && isDemoOwner(username));

  return (
    <aside
      className="hidden shrink-0 transition-[width] motion-reduce:transition-none lg:block"
      style={{
        width: folded ? "5.5rem" : "18rem",
        transitionDuration: "300ms",
        transitionTimingFunction: PANEL_EASE,
      }}
    >
      <div
        className="sticky top-4 ml-4 flex h-[calc(100svh-2rem)] flex-col overflow-hidden border border-(--dash-line-solid) bg-(--dash-surface) shadow-[0_10px_30px_-12px_rgb(32_38_26/0.18)] transition-[width] motion-reduce:transition-none"
        style={{
          width: folded ? "4.5rem" : "17rem",
          transitionDuration: "300ms",
          transitionTimingFunction: PANEL_EASE,
        }}
      >
        <div
          className={cn(
            "flex h-16 shrink-0 items-center",
            folded ? "justify-center" : "justify-between pr-3 pl-4",
          )}
        >
          <Link
            href="/"
            aria-label="Claus home"
            className={cn(
              "flex items-center gap-2.5 rounded-(--dash-radius-sm) p-1",
              dashFocus,
              folded && "hidden",
            )}
          >
            <LogoMark />
            <span
              className={cn("text-base font-semibold tracking-tight", label)}
            >
              Claus
            </span>
          </Link>
          <button
            type="button"
            onClick={toggle}
            aria-label={folded ? "Expand the sidebar" : "Collapse the sidebar"}
            aria-expanded={!folded}
            title={folded ? "Expand" : "Collapse"}
            className={cn(
              "flex size-9 items-center justify-center rounded-(--dash-radius-sm) text-(--dash-ash) transition-colors hover:bg-(--dash-tint) hover:text-(--dash-fg)",
              dashFocus,
            )}
          >
            <PanelLeft
              className="size-[1.125rem]"
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* One scroll for the whole panel: on a short screen every group
            stays reachable instead of the footer squeezing them. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-3 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <nav aria-label="Dashboard" className="shrink-0">
            {groupNav(items).map((group) => (
              <div
                key={group.label}
                className={folded ? "pt-2 first:pt-1" : "pt-4 first:pt-1"}
              >
                {/* Folded, a heading has no room: a hairline keeps the
                    groups apart instead of leaving uneven gaps. */}
                {folded ? (
                  <div
                    className="mx-3 mb-2 border-t border-(--dash-line)"
                    aria-hidden="true"
                  />
                ) : (
                  <p className="px-3 pb-1.5 text-[11px] font-medium tracking-[0.12em] text-(--dash-ash) uppercase">
                    {group.label}
                  </p>
                )}
                <ul className="grid gap-0.5">
                  {group.items.map((item) => (
                    <SideLink
                      key={item.href}
                      item={item}
                      pathname={pathname}
                      folded={folded}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div className="mt-auto shrink-0 border-t border-(--dash-line) pt-3">
            <ul className="grid gap-0.5">
              {footer.map((item) => (
                <SideLink
                  key={item.href}
                  item={item}
                  pathname={pathname}
                  folded={folded}
                />
              ))}
              <SideLink
                item={{
                  href: "/docs",
                  label: "Docs",
                  description: "",
                  icon: BookOpen,
                }}
                pathname={pathname}
                folded={folded}
              />
              <li>
                <button
                  type="button"
                  onClick={disconnect}
                  title={
                    folded ? (demo ? "Leave the demo" : "Sign out") : undefined
                  }
                  className={cn(
                    ITEM,
                    folded && "justify-center gap-0 px-0",
                    ITEM_IDLE,
                  )}
                >
                  <LogOut
                    className="size-[1.125rem] shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className={label}>
                    {demo ? "Leave the demo" : "Sign out"}
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </aside>
  );
}

function SideLink({
  item: { href, label, icon: Icon },
  pathname,
  folded,
}: {
  item: NavItem;
  pathname: string;
  folded: boolean;
}) {
  const active = isActive(pathname, href);
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        // Folded, the word is invisible: the tooltip and the accessible
        // name still carry it.
        title={folded ? label : undefined}
        aria-label={folded ? label : undefined}
        className={cn(
          ITEM,
          folded && "justify-center gap-0 px-0",
          active ? ITEM_ACTIVE : ITEM_IDLE,
        )}
      >
        <Icon
          className="size-[1.125rem] shrink-0"
          strokeWidth={1.6}
          aria-hidden="true"
        />
        <span className={labelClass(folded)}>{label}</span>
      </Link>
    </li>
  );
}

function MobileTabs({
  pathname,
  items,
}: {
  pathname: string;
  items: readonly NavItem[];
}) {
  return (
    <nav
      aria-label="Dashboard tabs"
      className="overflow-x-auto overscroll-x-contain"
    >
      <ul
        className="grid"
        style={{
          // Narrow enough that the seven tabs an account actually has fit a
          // phone without scrolling; the bar still scrolls if a type ever
          // shows more.
          gridTemplateColumns: `repeat(${items.length}, minmax(3rem, 1fr))`,
        }}
      >
        {items.map(({ href, label, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          const badge: number | undefined = undefined;
          const showBadge = typeof badge === "number" && badge > 0;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-15 flex-col items-center justify-center gap-1 px-1 text-center text-[11px] font-medium transition-colors",
                  dashFocus,
                  active
                    ? "text-(--dash-fg)"
                    : "text-(--dash-ash) hover:text-(--dash-fg)",
                )}
              >
                {active ? (
                  <span
                    className="absolute top-0 h-0.5 w-6 rounded-full bg-(--dash-accent)"
                    aria-hidden="true"
                  />
                ) : null}
                <div className="relative">
                  <Icon
                    className="size-[1.125rem]"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  {showBadge ? (
                    <span
                      className="absolute -top-1.5 -right-2.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-(--dash-fg) px-1 text-[9px] font-bold leading-none text-(--dash-surface) ring-2 ring-(--dash-surface) tabular-nums"
                      aria-hidden="true"
                    >
                      {badge > 99 ? "99+" : badge}
                    </span>
                  ) : null}
                </div>
                {short ?? label}
                {showBadge ? (
                  <span className="sr-only"> ({badge} pending)</span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function ModeToggle() {
  const { mode, toggleMode } = useDashboardMode();
  const dark = mode === "dark";
  return (
    <button
      type="button"
      onClick={toggleMode}
      className={cn(dashIconButton, "border border-(--dash-line)")}
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}

function AccountMenu() {
  const { username, disconnect } = useSession();
  const identity = username ? `@${username}` : "Account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        id="dashboard-account-menu-trigger"
        className={cn(
          "flex h-9 items-center gap-2 rounded-full border border-(--dash-line) pr-3.5 pl-1 text-sm font-medium transition-colors hover:bg-(--dash-tint)",
          dashFocus,
        )}
        aria-label={`${identity} account menu`}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-(--dash-fg) text-xs font-semibold text-(--dash-surface) uppercase">
          {username?.slice(0, 1) || "?"}
        </span>
        <span className="max-w-40 truncate">{identity}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        appearance="glass"
        align="end"
        sideOffset={8}
        className="min-w-52"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="dashboard-tile-title px-2 py-1.5">
            Signed in as {identity}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="bg-(--dash-line)" />
        <DropdownMenuItem
          className="cursor-pointer !text-(--dash-fg) focus:bg-(--dash-tint) focus:!text-(--dash-fg) [&_svg]:!text-(--dash-fg)"
          onClick={disconnect}
        >
          <LogOut aria-hidden="true" />{" "}
          {/* Leaving a sandbox is not signing out of anything — and what it
              leads to, a real sign-in, is the thing a visitor is looking
              for when they press it. */}
          {username && isDemoOwner(username) ? "Leave the demo" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
