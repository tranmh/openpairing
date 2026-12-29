import type { MetadataRoute } from "next";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { listPresetSlugs } from "@/lib/rankings/presets";
import { db } from "@/lib/db";

/**
 * Sub-sitemap for the public player directory & rating tools, nested at
 * `/public/players/sitemap.xml` (Next's "nesting sitemap.ts inside a route
 * segment" convention — a separate file per segment produces a separate
 * sitemap; see `app/robots.ts`, which lists both this and the app-root one so
 * crawlers can find it).
 *
 * Deliberately split from the app-root sitemap (`src/app/sitemap.ts`, whose
 * own docstring explicitly excludes individual player URLs as "tens of
 * thousands of DB-backed URLs... a separate feature if ever needed") — THIS
 * feature is that separate feature: it needs actual per-player profile URLs
 * indexed, not just the tool hubs the root sitemap already lists.
 *
 * INDEXABILITY RULE — must mirror
 * `src/app/public/players/[slugOrId]/page.tsx`'s `generateMetadata` robots
 * logic exactly, or this would submit URLs Google is told not to index:
 *   - `kind === "canonical"` (a `PlayerProfile` row with `consent = OPT_IN`,
 *     matched by publicSlug OR profileKey) → `{ index: true, follow: true }`
 *   - `kind === "stub"` (consenting tournament history, no PlayerProfile row)
 *     or `kind === "rating-list"` (imported DWZ/FIDE snapshot only) →
 *     `{ index: false }`
 * So the only player URLs that belong here are `PlayerProfile` rows with
 * `consent = OPT_IN` — filtered via the existing `@@index([consent])`, no
 * schema change needed. In practice this pool is small: consent defaults to
 * `NONE` and only flips to `OPT_IN` when a player explicitly enables public
 * visibility, so unless/until that's a large fraction of the directory, most
 * of the ~1.4M rating-list rows are NOT sitemap-eligible at all — they render
 * a real page (so links from the directory/search don't 404) but stay
 * noindex, exactly like today.
 *
 * A profile with both a `publicSlug` and a `profileKey` resolves successfully
 * at EITHER URL (see `resolvePlayerProfile`'s slug-then-key lookup) — only the
 * `publicSlug` is listed when present, so we don't submit two indexable URLs
 * for the same person (near-duplicate-content signal).
 */

/**
 * Hard cap on enumerated player-profile URLs. No silent truncation: if the
 * OPT_IN pool ever exceeds this, the most-recently-updated 5000 are listed
 * and the rest rely on internal links (the Rivals section, directory search)
 * for discovery instead of the sitemap — the same trade-off the root sitemap
 * already documents for its own excluded entity types.
 */
// DB-backed: any static/ISR config makes `next build` prerender this route,
// which needs a reachable DB — the Docker image build has none (P1001 aborted
// the deploy preflight). force-dynamic renders it per request instead, same
// as every sibling page under /public/players; crawler traffic is sparse and
// the query is bounded (indexed, ≤ MAX_PLAYER_URLS rows).
export const dynamic = "force-dynamic";

export const MAX_PLAYER_URLS = 5000;

/**
 * Tool / directory pages under `/public/players` worth an explicit entry in
 * THIS sub-sitemap so it's self-contained even though the root sitemap
 * already lists the hub + rankings + talents. Pure (no DB), so it's cheap to
 * unit-test in isolation from the player-profile query below.
 */
export function toolPages(base: string): MetadataRoute.Sitemap {
  const paths = [
    "/public/players",
    "/public/players/rankings",
    ...listPresetSlugs().map((slug) => `/public/players/rankings/${slug}`),
    "/public/players/talents",
    "/public/players/movers",
    "/public/players/percentile-map",
    "/public/players/milestones",
    "/public/players/talent-index",
    "/public/players/perf-gap",
  ];
  return paths.map((path) => ({
    url: `${base}${path}`,
    // Rankings/talents/milestones move on the DWZ/FIDE import cadence, same
    // as the root sitemap's ranking landings.
    changeFrequency: "weekly" as const,
  }));
}

/**
 * Canonical URL for one indexable player profile: prefer the human-readable
 * `publicSlug` when the profile has claimed one, else fall back to the
 * machine `profileKey`. Pure mapping, factored out so the URL-choice rule is
 * unit-testable without a DB round-trip.
 */
export function playerProfileUrl(
  base: string,
  profile: { profileKey: string; publicSlug: string | null },
): string {
  return `${base}/public/players/${profile.publicSlug ?? profile.profileKey}`;
}

async function playerProfileEntries(base: string): Promise<MetadataRoute.Sitemap> {
  const profiles = await db.playerProfile.findMany({
    // Only PlayerProfile rows with consent = OPT_IN are indexable — see the
    // module docstring. Filtered on the existing @@index([consent]).
    where: { consent: "OPT_IN" },
    select: { profileKey: true, publicSlug: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: MAX_PLAYER_URLS,
  });

  return profiles.map((profile) => ({
    url: playerProfileUrl(base, profile),
    lastModified: profile.updatedAt,
    changeFrequency: "monthly" as const,
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getServerBaseUrl();
  const players = await playerProfileEntries(base);
  return [...toolPages(base), ...players];
}
