import { buildDistDir } from "@/lib/build-dist-dir";

/**
 * What the service worker precaches, as glob patterns relative to the project
 * root (`globDirectory` of `createSerwistRoute` in
 * `src/app/serwist/[path]/route.ts`). Precaching is paid by every visitor on
 * their first page view — spectators on mobile data included — so it holds
 * only what the offline fallback (`/offline`, an additional precache entry of
 * the route) and the push notifications need:
 *
 * - every CSS file: `/offline` is served by the worker's fallback, and its
 *   stylesheets must already be stored. The runtime caches cannot be relied
 *   on: on a first visit the page loads its CSS before the worker controls it,
 *   so nothing of it reaches `defaultCache`'s `static-style-assets` cache.
 *   CSS file names are content hashes, so the patterns cannot pick `/offline`'s
 *   own files; all CSS is ~130 KiB.
 * - `public/icons/**`: the notification icon and badge (`src/lib/sw/push.ts`)
 *   and the app-manifest icons.
 *
 * JS chunks are left to `defaultCache`'s runtime rules (`/_next/static/*.js`
 * → CacheFirst "next-static-js-assets"): `/offline` is server-rendered static
 * text and reads fine without them. Fonts are left out too (the next/font
 * fallback font stands in), as are the default `public/*.svg` files.
 *
 * The CSS globs are paths in the build directory (`buildDistDir`: `.next`,
 * `.next-offline` for the offline build, or `NEXT_DIST_DIR` — e2e/run.sh
 * builds into `.next-e2e` / `.next-e2e-offline`): the worker of a build in
 * another directory must list that build's files, not a stale or missing
 * `.next/static`.
 */
export function precacheGlobPatterns(distDir = `${buildDistDir()}/`): string[] {
  return [`${distDir}static/**/*.css`, "public/icons/**/*"];
}
