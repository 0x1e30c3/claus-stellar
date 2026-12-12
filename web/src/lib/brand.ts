// Product name and the namespaces derived from it. KEY_NS feeds key
// derivation (PIN escrow, sealed payloads): changing it after launch makes
// every existing key and ciphertext unreadable.
export const APP_NAME = "Claus";
export const KEY_NS = "claus";

/** The public repository: the footer, the docs' "source" links. One place. */
export const REPO_URL = "https://github.com/0x1e30c3/claus-stellar";

/**
 * The dashboard's paper, light and dark (`--dash-bg` in globals.css). The
 * installed app's splash screen, its status bar and the offline page use
 * these, so opening Claus from the home screen is one colour from the first
 * frame. Change them with the tokens, not apart from them.
 */
export const PAPER = { light: "#f5f3ea", dark: "#20261a" } as const;
