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
import type { AccountType } from "../../server/modules/accounts/accounts.schema";

export type { AccountType };

export type AccountTypeInfo = {
  type: AccountType;
  label: string;
  /** One plain sentence: what you do with this account. */
  summary: string;
  /** What the dashboard opens with for this type, in words not nouns. */
  tools: string;
  /** The line that helps someone recognise themselves in it. */
  goodIf: string;
};

export const ACCOUNT_TYPES: readonly AccountTypeInfo[] = [
  {
    type: "personal",
    label: "Personal",
    summary:
      "Get paid back by friends, take money from anyone with a link, and bill clients by the job.",
    tools:
      "Requests, a link anyone can pay, and invoices that chase themselves",
    goodIf:
      "You are paid as a person: bills split with friends, or clients paying for your work.",
  },
  {
    type: "business",
    label: "Business",
    summary:
      "Sell from your own site, and reconcile what lands against what you billed.",
    tools: "Invoices, a shop page, and API keys for your own checkout",
    goodIf:
      "Your own software creates the checkout and listens for the webhook.",
  },
];

export function accountTypeInfo(type: AccountType): AccountTypeInfo {
  return ACCOUNT_TYPES.find((t) => t.type === type) ?? ACCOUNT_TYPES[0];
}

// Dashboard routes each type shows, in navigation order. The rest stay
// reachable from Settings ("Other tools"); nothing is locked away.
const NAV: Record<AccountType, readonly string[]> = {
  // What a freelancer had is personal now: one person paid by friends and
  // by clients is one kind of account, not two. The shop is not: a page of
  // items with stock is a business's, and a person selling one thing has a
  // payment link for it. It stays one click away under Other tools, and a
  // person gets Markets in its place: what their money is worth elsewhere.
  personal: [
    DASHBOARD_PATH,
    AGENTS_PATH,
    LINKS_PATH,
    REQUESTS_PATH,
    INVOICES_PATH,
    TRANSACTIONS_PATH,
    SAVINGS_PATH,
    MARKETS_PATH,
    SETTINGS_PATH,
  ],
  business: [
    DASHBOARD_PATH,
    AGENTS_PATH,
    INVOICES_PATH,
    TRANSACTIONS_PATH,
    SAVINGS_PATH,
    STOREFRONT_PATH,
    LINKS_PATH,
    DEVELOPERS_PATH,
    SETTINGS_PATH,
  ],
};

/**
 * Orders `items` for the account type and drops the ones it doesn't use.
 * Without a type yet (before onboarding) every item is shown.
 */
export function navFor<T extends { href: string }>(
  type: AccountType | null,
  items: readonly T[],
): T[] {
  if (!type) return [...items];
  return NAV[type].flatMap((href) => items.filter((i) => i.href === href));
}

/** Items the account type hides, for the "Other tools" list in Settings. */
export function hiddenFor<T extends { href: string }>(
  type: AccountType | null,
  items: readonly T[],
): T[] {
  if (!type) return [];
  return items.filter((i) => !NAV[type].includes(i.href));
}
