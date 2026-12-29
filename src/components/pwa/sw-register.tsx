"use client";

import { SerwistProvider } from "@serwist/turbopack/react";

/**
 * Registers the service worker (`src/app/sw.ts`, served by
 * `src/app/serwist/[path]/route.ts`) on every page, for web push
 * (docs/plans/web-push-notifications.md) and the offline fallback.
 *
 * - `reloadOnOnline={false}`: serwist's default reloads the page when the
 *   network comes back, which would wipe an arbiter's unsaved form.
 * - `cacheOnNavigation={false}`: serwist's default re-fetches every pathname
 *   the client router pushes, just to put it in a cache — a second request per
 *   navigation, and authenticated pages in Cache Storage. Public tournament
 *   pages are still cached by their own rule as they load.
 * - `updateViaCache: "none"`: the browser checks `sw.js` past the HTTP cache,
 *   so a deploy reaches open tabs.
 * - `type: "classic"`: the bundled worker has no imports or exports, and a
 *   classic worker also runs in browsers without module service workers.
 *
 * Registered in development too: the route builds the worker under
 * `next dev`, where serwist's `defaultCache` is NetworkOnly for everything.
 */
const REGISTRATION_OPTIONS: RegistrationOptions = {
  scope: "/",
  type: "classic",
  updateViaCache: "none",
};

export function ServiceWorkerRegister() {
  return (
    <SerwistProvider
      swUrl="/serwist/sw.js"
      reloadOnOnline={false}
      cacheOnNavigation={false}
      options={REGISTRATION_OPTIONS}
    />
  );
}
