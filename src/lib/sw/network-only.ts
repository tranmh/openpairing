/**
 * Requests the service worker (`src/app/sw.ts`) must never answer from a
 * cache. They are routed to `NetworkOnly` ahead of serwist's `defaultCache`,
 * whose production rules would otherwise put them in caches:
 *
 * - `/api/**` GETs: `defaultCache` routes same-origin `/api/` GETs to
 *   `NetworkFirst({ cacheName: "apis", networkTimeoutSeconds: 10 })` — a GET
 *   slower than 10 s (or any GET offline) would get the last cached answer, e.g.
 *   an arbiter's round data from before a result was entered.
 * - pages behind the login (`(dashboard)` routes and `/account`): documents and
 *   RSC payloads fall into `defaultCache`'s `NetworkFirst` caches ("pages-rsc",
 *   "pages-rsc-prefetch", "others"); offline they would show an old tournament
 *   state, and they would keep authenticated pages in Cache Storage after
 *   sign-out. Offline, a document still gets the `/offline` fallback (serwist
 *   adds its fallback plugin to every runtime-caching handler, NetworkOnly
 *   included).
 *
 * - personal pages outside the login (`PERSONAL_PAGE_PREFIXES`,
 *   `PERSONAL_TOURNAMENT_PAGES`): pages gated by a cookie or a token in the
 *   query. In a `NetworkFirst` cache they would outlive the session on a shared
 *   device (club PC, kiosk tablet) and be shown offline to the next person.
 *
 * Public tournament pages keep their deliberate `NetworkFirst` rule, which
 * comes after this one in `sw.ts`.
 */

/** Path prefixes of pages behind the login: every top-level route of
 * `src/app/(dashboard)/` plus `/account` (also a top-level route). Pinned
 * against the directory by `__tests__/network-only.test.ts`. */
export const PRIVATE_PAGE_PREFIXES = [
  "/account",
  "/actions",
  "/admin",
  "/events",
  "/league",
  "/me",
  "/rating-lists",
  "/sync",
  "/tournaments",
] as const;

/** Path prefixes of public pages that are personal: the auth pages (a reset
 * token in `/reset-password`'s query) and token-gated public pages
 * (`/public/email-preferences?token=…`, `/public/profile/claim?key=…` and its
 * magic-link landing `/claim/confirm?t=…`). Pinned against `src/app` by
 * `__tests__/network-only.test.ts`. */
export const PERSONAL_PAGE_PREFIXES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/public/email-preferences",
  "/public/profile/claim",
] as const;

/** Sub-pages of `/public/tournaments/<slugOrId>/` that are personal: the
 * player portal (cookie-gated, incl. its `access` magic-link landing), the
 * registration form, `manage` (the organiser's way into the dashboard) and
 * `play/<gameId>` (an online game, seated by the portal cookie or the
 * account; docs/plans/online-play.md). */
export const PERSONAL_TOURNAMENT_PAGES = ["portal", "manage", "register", "play"] as const;

function hasPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isApiPath(pathname: string): boolean {
  return hasPrefix(pathname, "/api");
}

export function isPrivatePagePath(pathname: string): boolean {
  return PRIVATE_PAGE_PREFIXES.some((prefix) => hasPrefix(pathname, prefix));
}

/** Whether a path is a personal page outside the login (see
 * `PERSONAL_PAGE_PREFIXES`, `PERSONAL_TOURNAMENT_PAGES`). Also used by the
 * notification click (`push.ts`): such a window is never navigated away. */
export function isPersonalPagePath(pathname: string): boolean {
  if (PERSONAL_PAGE_PREFIXES.some((prefix) => hasPrefix(pathname, prefix))) {
    return true;
  }
  const [, publicSegment, tournaments, slug, page] = pathname.split("/");
  return (
    publicSegment === "public" &&
    tournaments === "tournaments" &&
    Boolean(slug) &&
    (PERSONAL_TOURNAMENT_PAGES as readonly string[]).includes(page ?? "")
  );
}

/**
 * Whether the worker leaves a request to the browser (no `respondWith`):
 * every cross-origin request. The worker's own CSP (`connect-src 'self'`,
 * served with `sw.js` by `security-headers.ts`) would block the worker's
 * `fetch()` of a cross-origin URL, and `defaultCache` sends every
 * cross-origin GET through `NetworkFirst({ cacheName: "cross-origin" })` —
 * that would break tournament logos (`img-src https:`) and the Umami script
 * on its own subdomain. Left to the browser, the page's CSP applies.
 */
export function bypassesWorker(requestUrl: string, origin: string): boolean {
  try {
    return new URL(requestUrl).origin !== new URL(origin).origin;
  } catch {
    return true;
  }
}

/** Matcher for the worker's NetworkOnly rule: a same-origin request to the
 * API, to a page behind the login or to a personal page outside it. */
export function isNetworkOnlyRequest({
  sameOrigin,
  url,
}: {
  sameOrigin: boolean;
  url: { pathname: string };
}): boolean {
  return (
    sameOrigin &&
    (isApiPath(url.pathname) ||
      isPrivatePagePath(url.pathname) ||
      isPersonalPagePath(url.pathname))
  );
}
