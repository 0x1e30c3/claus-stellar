// What an API key may do. Three scopes, because three kinds of harm:
// reading leaks, writing creates or closes things people see, and moving
// builds transactions that take money out of a balance. A key carries only
// what it was given when it was made; there is no way to widen one later,
// only to make another.
//
// `move` never lets a key move money by itself: a deposit, send or
// withdrawal still needs the wallet's signature. It is a scope because an
// unsigned transaction put in front of a person is still a request to sign,
// and a key that cannot build one cannot be used to phish one.

export const SCOPES = ["read", "write", "move"] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABEL: Record<Scope, string> = {
  read: "Read checkouts, invoices, links, balances and reports",
  write: "Create, change and void checkouts, invoices and links",
  move: "Prepare deposits, sends and withdrawals for a wallet to sign",
};

/** What a key made before scopes existed has: everything it could do then. */
export const LEGACY_SCOPES: Scope[] = ["read", "write"];

/** The scope a request needs: a GET reads, anything else writes, `/stellar/` moves. */
export function scopeFor(method: string, path: string): Scope {
  if (path.startsWith("/api/v1/stellar/")) return "move";
  return method === "GET" || method === "HEAD" ? "read" : "write";
}

/** A list from the database or a form, kept to known scopes in a fixed order. */
export function normaliseScopes(values: readonly string[]): Scope[] {
  return SCOPES.filter((s) => values.includes(s));
}

/** Days a key may live: 30, 90, 365, or null for until revoked. */
export const KEY_LIFETIMES = [30, 90, 365, null] as const;
