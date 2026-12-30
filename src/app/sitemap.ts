import type { MetadataRoute } from "next";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { listPresetSlugs } from "@/lib/rankings/presets";

/**
 * First sitemap for the site, added with the ranking directory — its preset
 * landings (Bundesland / youth / women top lists) are the pages crawlers can't
 * discover from the DB-driven UI alone. Static public surfaces ride along.
 *
 * Deliberately NOT enumerated: tournaments, players, clubs, events — those are
 * tens of thousands of DB-backed URLs that are all reachable by crawling the
 * listed hub pages, and a DB-driven sitemap would need its own pagination and
 * caching story (separate feature if ever needed).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = getServerBaseUrl();

  const hubs = [
    "",
    "/archive",
    "/help",
    "/help/arbiter",
    "/help/admin",
    "/help/dev",
    "/help/offline",
    "/help/leagues",
    "/download",
    "/public/clubs",
    "/public/players",
    "/public/stats",
  ].map((path) => ({
    url: `${base}${path || "/"}`,
    changeFrequency: "daily" as const,
  }));

  const rankingLandings = [
    "/public/players/rankings",
    ...listPresetSlugs().map((slug) => `/public/players/rankings/${slug}`),
    "/public/players/talents",
    "/public/clubs/talent-pipeline",
  ].map((path) => ({
    url: `${base}${path}`,
    // Rankings move on the weekly DWZ / monthly FIDE import cadence.
    changeFrequency: "weekly" as const,
  }));

  return [...hubs, ...rankingLandings];
}
