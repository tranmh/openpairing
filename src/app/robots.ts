import type { MetadataRoute } from "next";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { BLOCKED_CRAWLERS } from "@/lib/metadata/blocked-crawlers";

const ROBOTS_ALLOW = ["/", "/api/og/", "/api/mcp", "/api/public/*ical", "/api/public/*.rss"];

const ROBOTS_DISALLOW = [
  // JSON for the app's own pages, not documents.
  "/api/",
  // One URL per player, nothing a player page does not say: the claim form
  // and the one-sided compare page. Their links carry no href either
  // (components/profile/uncrawled-link.tsx).
  "/public/profile/claim",
  "/public/players/compare",
];

/**
 * The site had no robots.txt at all before this — search engines default to
 * "crawl everything," which is what we want, but nothing told them WHERE the
 * sitemaps are. Nesting `sitemap.ts` inside `src/app/public/players/` (see
 * that file) produces a second, separate sitemap at
 * `/public/players/sitemap.xml`; Next does not auto-link nested sitemaps into
 * the root one, so both must be listed here explicitly or the player-profile
 * sitemap is unreachable by crawlers.
 */
export default function robots(): MetadataRoute.Robots {
  const base = getServerBaseUrl();
  return {
    rules: [
      {
        userAgent: "*",
        // Open under /api/: the share images (link previews), the MCP
        // endpoint (Claude-User reads robots.txt), calendar and RSS feeds.
        allow: ROBOTS_ALLOW,
        disallow: ROBOTS_DISALLOW,
      },
      { userAgent: [...BLOCKED_CRAWLERS], disallow: "/" },
    ],
    sitemap: [`${base}/sitemap.xml`, `${base}/public/players/sitemap.xml`],
  };
}
