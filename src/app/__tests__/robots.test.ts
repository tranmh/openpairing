import { describe, it, expect } from "vitest";
import robots from "../robots";
import { BLOCKED_CRAWLERS } from "@/lib/metadata/blocked-crawlers";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

/**
 * Before this feature the site had no robots.txt — search engines default to
 * "crawl everything" without one, but they also have no way to discover the
 * player-profile sub-sitemap nested at /public/players/sitemap.xml (Next does
 * not auto-link nested sitemaps into the root one). This pins that both
 * sitemaps are listed, what is closed to every crawler, and which crawlers
 * get nothing at all.
 */
describe("robots()", () => {
  const base = getServerBaseUrl();
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const everyone = rules.find((r) => r.userAgent === "*");
  const blocked = rules.find((r) => Array.isArray(r.userAgent));

  it("allows crawling, except the API (share images, MCP, feeds open) and the per-player claim and compare links", () => {
    expect(everyone?.allow).toEqual(["/", "/api/og/", "/api/mcp", "/api/public/*ical", "/api/public/*.rss"]);
    expect(everyone?.disallow).toEqual(["/api/", "/public/profile/claim", "/public/players/compare"]);
  });

  it("closes the whole site to the AI training / search and SEO crawlers seen in the logs", () => {
    expect(blocked?.disallow).toBe("/");
    expect(blocked?.userAgent).toEqual([...BLOCKED_CRAWLERS]);
    for (const bot of ["ExaSearchBot", "GPTBot", "CCBot", "MJ12bot", "SERankingBacklinksBot", "Amzn-SearchBot"]) {
      expect(BLOCKED_CRAWLERS).toContain(bot);
    }
  });

  it("keeps search engines and the user-initiated assistants out of the block list", () => {
    for (const ok of ["Googlebot", "Bingbot", "Claude-User", "ChatGPT-User", "Perplexity-User"]) {
      expect(BLOCKED_CRAWLERS).not.toContain(ok);
    }
  });

  it("lists both the root sitemap and the nested players sitemap", () => {
    expect(result.sitemap).toEqual([`${base}/sitemap.xml`, `${base}/public/players/sitemap.xml`]);
  });
});
