/**
 * The one test QR Gaian's sandbox documents: a VietQR for TRAN MINH QUANG at
 * Techcombank, with no amount in it. Offered on the screen only when the
 * deployment talks to the sandbox, so a demo does not need a phone.
 */
export const SANDBOX_VIETQR =
  "00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B";

/** USDC base units (7 places) short of a target, rounded up to whole cents. */
export function shortfallCents(have: bigint, need: bigint): string | null {
  if (have >= need) return null;
  const gap = need - have;
  const cents = (gap + 99_999n) / 100_000n;
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}
