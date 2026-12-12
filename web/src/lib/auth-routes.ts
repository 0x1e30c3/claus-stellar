export const PRIVY_ACCESS_TOKEN_COOKIE = "privy-token";
export const PRIVY_SESSION_COOKIE = "privy-session";
export const DASHBOARD_PATH = "/dashboard";
export const LINKS_PATH = "/links";
export const DEVELOPERS_PATH = "/developers";
export const SETTINGS_PATH = "/settings";
export const INVOICES_PATH = "/invoices";
export const TRANSACTIONS_PATH = "/transactions";
export const STOREFRONT_PATH = "/storefront";
export const REQUESTS_PATH = "/requests";
export const AGENTS_PATH = "/agents";
export const SAVINGS_PATH = "/savings";
export const MARKETS_PATH = "/markets";
export const SIGN_IN_PATH = "/";
export const REFRESH_PATH = "/refresh";

export const DASHBOARD_PATHS = [
  DASHBOARD_PATH,
  LINKS_PATH,
  SETTINGS_PATH,
  DEVELOPERS_PATH,
  INVOICES_PATH,
  TRANSACTIONS_PATH,
  STOREFRONT_PATH,
  REQUESTS_PATH,
  AGENTS_PATH,
  SAVINGS_PATH,
  MARKETS_PATH,
] as const;
const authOnlyPublicRoutes = [SIGN_IN_PATH] as const;

export function isDashboardRoute(pathname: string): boolean {
  return DASHBOARD_PATHS.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export const isProtectedRoute = isDashboardRoute;

export function isAuthOnlyPublicRoute(pathname: string): boolean {
  return authOnlyPublicRoutes.includes(
    pathname as (typeof authOnlyPublicRoutes)[number],
  );
}
