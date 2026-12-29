/**
 * The directory `next build` writes to and `next start` serves from (Next's
 * `distDir`), one definition for every build:
 *
 * - `NEXT_DIST_DIR` when set: e2e/run.sh builds the production server of a
 *   test run into its own directory (`.next-e2e`; `.next-e2e-offline` for
 *   `--profile offline`), so a developer's `.next` — and the dev server's
 *   state in `.next/dev` — stays untouched;
 * - else `.next-offline` for the offline build (`OPENPAIRING_BUILD=offline`,
 *   docs/plans/offline-single-binary.md, finding 16; `OFFLINE_DIST_DIR` of
 *   `src/lib/offline/build.ts` is this constant). `scripts/build-offline.mjs`
 *   removes `NEXT_DIST_DIR` from its build's environment: the binary's build
 *   always lands here;
 * - else `.next`.
 *
 * Read by next.config.ts and by the service worker's precache list
 * (src/lib/sw/precache.ts: its globs are paths inside this directory), so
 * both always name the same directory. A relative path without a trailing
 * slash; Next itself refuses a directory outside the project.
 *
 * No import of `src/lib/offline/` here (the seams rule): the offline build's
 * switch is read by its variable name, pinned against `isOfflineBuild` by the
 * test.
 */
export const OFFLINE_BUILD_DIST_DIR = ".next-offline";

export function buildDistDir(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const dir = env.NEXT_DIST_DIR?.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (dir) return dir;
  return env.OPENPAIRING_BUILD === "offline" ? OFFLINE_BUILD_DIST_DIR : ".next";
}
