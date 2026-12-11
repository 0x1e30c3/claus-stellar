// A savings pot's lock, read the way claus_router reads it (lib.rs
// `vault_open` and `tighter`). Pure. The contract is the guard; this copy
// exists so the screen can say "open" and so a looser lock is refused with a
// sentence before anyone is asked to sign a transaction that would fail.

export type ChainVault = { lockUntil: bigint; goalUnits: bigint };

/** The contract's own sentence for `Error::Loosened` (code 19). */
export const LOOSENED = "That lock can only be made stricter until it opens.";

/**
 * Whether a pot may give money out now: no vault, the time has reached
 * `lockUntil`, or it holds at least a goal above zero. `now` is unix seconds.
 */
export function vaultOpen(
  vault: ChainVault | null,
  heldUnits: bigint,
  now: bigint,
): boolean {
  if (!vault) return true;
  return (
    now >= vault.lockUntil ||
    (vault.goalUnits > 0n && heldUnits >= vault.goalUnits)
  );
}

/**
 * Whether `next` opens no sooner than `current` by either road. A goal of 0
 * is no goal road at all, so dropping a goal tightens and adding one where
 * there was none loosens.
 */
export function tighter(current: ChainVault, next: ChainVault): boolean {
  return (
    next.lockUntil >= current.lockUntil &&
    (next.goalUnits === 0n ||
      (current.goalUnits > 0n && next.goalUnits >= current.goalUnits))
  );
}
