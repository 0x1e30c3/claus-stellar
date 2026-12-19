export const API_VERSION = "2026-12-18";

export type ApiVersionResult =
  | { ok: true; version: typeof API_VERSION }
  | { ok: false };

export function negotiateApiVersion(
  requested: string | null,
): ApiVersionResult {
  if (requested === null || requested === API_VERSION)
    return { ok: true, version: API_VERSION };
  return { ok: false };
}
