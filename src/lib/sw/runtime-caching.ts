/**
 * The order of the service worker's runtime caching rules (src/app/sw.ts).
 * Serwist uses the first rule whose matcher accepts a request, so the order
 * is the behaviour: NetworkOnly first (the API and the pages behind the
 * login — the public-page pattern below also matches
 * /api/public/tournaments/<slug>/... URLs), then the offline cache of public
 * tournament pages, then serwist's defaults. Pure: the handlers come from the
 * worker, so this module runs under vitest.
 */
import { isNetworkOnlyRequest } from "./network-only";

/** Public tournament pages kept for offline viewing; not the register form or the portal. */
export const PUBLIC_TOURNAMENT_PAGE = /\/public\/tournaments\/[^/]+(\/(?!register|portal).*)?$/;

export function orderedRuntimeCaching<NetworkOnlyHandler, PagesHandler, Rule>(parts: {
  networkOnly: NetworkOnlyHandler;
  tournamentPages: PagesHandler;
  defaults: readonly Rule[];
}) {
  return [
    { matcher: isNetworkOnlyRequest, handler: parts.networkOnly, method: "GET" as const },
    { matcher: PUBLIC_TOURNAMENT_PAGE, handler: parts.tournamentPages, method: "GET" as const },
    ...parts.defaults,
  ];
}
