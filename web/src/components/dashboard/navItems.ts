import {
  ChartCandlestick,
  Code2,
  FileText,
  Inbox,
  LayoutGrid,
  Link2,
  PiggyBank,
  Settings,
  Sparkles,
  Store,
  Table2,
} from "lucide-react";
import {
  AGENTS_PATH,
  DASHBOARD_PATH,
  DEVELOPERS_PATH,
  INVOICES_PATH,
  LINKS_PATH,
  MARKETS_PATH,
  REQUESTS_PATH,
  SAVINGS_PATH,
  SETTINGS_PATH,
  STOREFRONT_PATH,
  TRANSACTIONS_PATH,
} from "../../lib/auth-routes";

export type NavItem = {
  href: string;
  label: string;
  /** Mobile tab label, when the full one doesn't fit. */
  short?: string;
  /** For the "Other tools" list in Settings. */
  description: string;
  icon: typeof LayoutGrid;
};

// Every dashboard page. The account type (features/account) picks which of
// these the navigation shows and in what order.
export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: DASHBOARD_PATH,
    label: "Overview",
    description: "Balance, payment link and recent activity.",
    icon: LayoutGrid,
  },
  {
    href: AGENTS_PATH,
    label: "Agents",
    description: "Ask about your money, and run the seats that think.",
    icon: Sparkles,
  },
  {
    href: LINKS_PATH,
    label: "Links",
    description: "Reusable payment links with a fixed or open amount.",
    icon: Link2,
  },
  {
    href: INVOICES_PATH,
    label: "Invoices",
    description: "Invoices that mark themselves paid, one-off or recurring.",
    icon: FileText,
  },
  {
    href: TRANSACTIONS_PATH,
    label: "Transactions",
    short: "Txns",
    description: "Every ledger posting, sortable and exportable.",
    icon: Table2,
  },
  {
    href: SAVINGS_PATH,
    label: "Savings",
    description:
      "Put money to work in Blend, a DeFindex vault or a Treasury bond.",
    icon: PiggyBank,
  },
  {
    href: MARKETS_PATH,
    label: "Markets",
    description: "Currency rates from Reflector and prices on the Stellar DEX.",
    icon: ChartCandlestick,
  },
  {
    href: STOREFRONT_PATH,
    label: "Shop",
    description: "A page of things people can pay for, at your own address.",
    icon: Store,
  },
  {
    href: REQUESTS_PATH,
    label: "Requests",
    description: "Ask another @username to pay you, end-to-end encrypted.",
    icon: Inbox,
  },
  {
    href: DEVELOPERS_PATH,
    label: "Developers",
    short: "Dev",
    description: "Checkout API, API keys and signed webhooks.",
    icon: Code2,
  },
  {
    href: SETTINGS_PATH,
    label: "Settings",
    description: "Account, notifications and recovery.",
    icon: Settings,
  },
];

export type NavGroup = { label: string; items: NavItem[] };

// What people come to do, in the sidebar's order. The account type still
// decides which items exist and their order inside a group; this only
// decides which heading each sits under.
const GROUPS: readonly { label: string; hrefs: readonly string[] }[] = [
  {
    label: "Money",
    hrefs: [DASHBOARD_PATH, SAVINGS_PATH, MARKETS_PATH, TRANSACTIONS_PATH],
  },
  {
    label: "Get paid",
    hrefs: [LINKS_PATH, INVOICES_PATH, STOREFRONT_PATH, REQUESTS_PATH],
  },
  { label: "Agents", hrefs: [AGENTS_PATH] },
  { label: "Build", hrefs: [DEVELOPERS_PATH] },
];

/**
 * The shown items under their headings. Settings is left out (the sidebar
 * pins it to the bottom), an empty group is dropped, and an item no group
 * names lands under "More" rather than disappearing.
 */
export function groupNav(items: readonly NavItem[]): NavGroup[] {
  const shown = items.filter((i) => i.href !== SETTINGS_PATH);
  const groups = GROUPS.map((g) => ({
    label: g.label,
    items: shown.filter((i) => g.hrefs.includes(i.href)),
  }));
  const named = new Set(GROUPS.flatMap((g) => g.hrefs));
  const rest = shown.filter((i) => !named.has(i.href));
  if (rest.length) groups.push({ label: "More", items: rest });
  return groups.filter((g) => g.items.length > 0);
}
