/**
 * Route segment config of GET handlers that must run on every request.
 *
 * Next (without Cache Components) prerenders a GET route handler at build
 * time only when static generation is enabled for it: `dynamic` is
 * `"force-static"`/`"error"`, `revalidate` is `false` or > 0, or it exports
 * `generateStaticParams` (next/dist/server/route-modules/app-route/helpers/
 * is-static-gen-enabled.js). The prerender then bails out to per-request
 * execution only when the handler touches a request-time API (headers(),
 * cookies(), the request object, …).
 *
 * Before the route-helper sweep, stats/activity/leaderboards exported a
 * `revalidate` but started with `await getTranslations("apiError")`, which
 * reads headers() (next-intl RequestLocale) — so they always ran per request.
 * `route()` translates lazily, only when it builds an error response, so the
 * success path no longer touches a request-time API and the `revalidate`
 * export would start caching. These routes pin the old behaviour with an
 * explicit `dynamic = "force-dynamic"` instead.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const API_ROOT = path.join(REPO_ROOT, "src/app/api");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : walk(full);
    return /^route\.tsx?$/.test(e.name) ? [full] : [];
  });
}

const rel = (abs: string) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");
const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");

/** GET handlers that ran per request before the sweep and must keep doing so. */
const PER_REQUEST_ROUTES = [
  "src/app/api/public/stats/route.ts",
  "src/app/api/public/activity/route.ts",
  "src/app/api/public/leaderboards/route.ts",
];

/**
 * Static-path routes that opt into static generation on purpose. Reviewed:
 * their dynamic-API usage did not change in the sweep (they never translated;
 * they read `request.url` only when NEXT_PUBLIC_BASE_URL is unset).
 */
const REVIEWED_STATIC_GEN_ROUTES = [
  "src/app/api/public/tournaments.ics/route.ts",
  "src/app/api/public/tournaments.rss/route.ts",
];

const DYNAMIC_FORCE = /^export const dynamic = "force-dynamic";$/m;
const REVALIDATE = /^export const revalidate\b/m;
const STATIC_GEN = /^export const (?:revalidate = (?!0\b)|dynamic = "(?:force-static|error)")|^export (?:async )?function generateStaticParams\b/m;

describe("route segment config", () => {
  it.each(PER_REQUEST_ROUTES)("%s runs per request (force-dynamic, no revalidate)", (file) => {
    const source = read(file);
    expect(source).toMatch(DYNAMIC_FORCE);
    // `revalidate` is overridden by force-dynamic (next/dist/build/utils.js sets
    // appConfig.revalidate = 0); keeping it would suggest a cache that never applies.
    expect(source).not.toMatch(REVALIDATE);
  });

  it("no other static-path route opts into static generation unreviewed", () => {
    const offenders = walk(API_ROOT)
      .map(rel)
      // Dynamic segments without generateStaticParams are never prerendered.
      // (build/index.js only marks them static with dynamic = "error"/"force-static").
      .filter(
        (file) =>
          !/\[[^\]]+\]/.test(file) ||
          /generateStaticParams|dynamic = "(?:force-static|error)"/.test(read(file)),
      )
      .filter((file) => STATIC_GEN.test(read(file)))
      .filter((file) => !DYNAMIC_FORCE.test(read(file)))
      .filter((file) => !REVIEWED_STATIC_GEN_ROUTES.includes(file));
    expect(offenders).toEqual([]);
  });
});
