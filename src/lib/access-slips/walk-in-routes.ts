/**
 * The walk-in link's routing in `next.config.ts` (findings 80 / 85). Pure, no
 * imports: the config loads it by relative path.
 *
 * - A `?t=` on the access page is redirected to the exchange route BEFORE any
 *   rendering: a `redirect()` inside the page answers 200 and a client-side
 *   redirect once the layout has started streaming. The query (the token) is
 *   passed through by Next; the exchange's own answer carries no token.
 * - `Referrer-Policy: no-referrer` on both: the baseline header of every path
 *   (`security-headers.ts`) would otherwise replace the route's own — the
 *   last matching rule of `headers()` wins, so these come after it.
 */
export const WALK_IN_ACCESS_SOURCE = "/public/tournaments/:slugOrId/portal/access";
export const WALK_IN_EXCHANGE_SOURCE = "/api/public/tournaments/:slugOrId/portal/walk-in";

export const walkInRedirects = [
  { source: WALK_IN_ACCESS_SOURCE, has: [{ type: "query" as const, key: "t" }], destination: WALK_IN_EXCHANGE_SOURCE, permanent: false },
];

export const walkInHeaders = [WALK_IN_ACCESS_SOURCE, WALK_IN_EXCHANGE_SOURCE].map((source) => ({
  source,
  headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
}));
