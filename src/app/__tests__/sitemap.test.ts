import { describe, it, expect } from "vitest";
import sitemap from "../sitemap";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { listPresetSlugs } from "@/lib/rankings/presets";

/**
 * `sitemap.ts` had zero test coverage. Its own docstring is explicit about
 * what must and must not appear: static/hub public surfaces ride along,
 * ranking presets are enumerated, and tournaments/players/clubs/events are
 * DELIBERATELY excluded (unbounded DB-backed URL sets, discoverable via
 * crawling the hub pages instead). This pins both halves of that contract so
 * a future edit can't silently drop a hub route or start enumerating one of
 * the excluded entity types.
 */
describe("sitemap()", () => {
  const base = getServerBaseUrl();
  const entries = sitemap();
  const urls = entries.map((e) => e.url);
  const suffixes = urls.map((u) => u.slice(base.length));

  it("every entry's URL is anchored to the server base URL", () => {
    for (const url of urls) {
      expect(url.startsWith(base)).toBe(true);
    }
  });

  it("includes the root, /archive, and /help hub pages", () => {
    expect(suffixes).toContain("/");
    expect(suffixes).toContain("/archive");
    expect(suffixes).toContain("/help");
  });

  it("includes the public clubs/players/stats hubs", () => {
    expect(suffixes).toContain("/public/clubs");
    expect(suffixes).toContain("/public/players");
    expect(suffixes).toContain("/public/stats");
  });

  it("includes the rankings index and talents landing", () => {
    expect(suffixes).toContain("/public/players/rankings");
    expect(suffixes).toContain("/public/players/talents");
  });

  it("includes the club talent-pipeline landing", () => {
    expect(suffixes).toContain("/public/clubs/talent-pipeline");
  });

  it("includes one entry per preset slug from listPresetSlugs(), under /public/players/rankings/<slug>", () => {
    const presetSlugs = listPresetSlugs();
    expect(presetSlugs.length).toBeGreaterThan(0);
    for (const slug of presetSlugs) {
      expect(suffixes).toContain(`/public/players/rankings/${slug}`);
    }
  });

  it("hub pages use changeFrequency 'daily'; ranking landings use 'weekly'", () => {
    const root = entries.find((e) => e.url === `${base}/`);
    const rankingsIndex = entries.find(
      (e) => e.url === `${base}/public/players/rankings`,
    );
    expect(root?.changeFrequency).toBe("daily");
    expect(rankingsIndex?.changeFrequency).toBe("weekly");
  });

  it("does NOT enumerate individual tournaments, players, clubs, or events (unbounded DB-backed sets, excluded by design)", () => {
    for (const suffix of suffixes) {
      expect(suffix).not.toMatch(/^\/tournaments\/./);
      expect(suffix).not.toMatch(/^\/public\/tournaments\//);
      expect(suffix).not.toMatch(/^\/public\/events\//);
      // /public/clubs is the hub; /public/clubs/talent-pipeline is the one
      // enumerated landing — anything else nested would be a per-club detail.
      if (suffix.startsWith("/public/clubs/")) {
        expect(suffix).toMatch(/^\/public\/clubs\/talent-pipeline/);
      }
      // /public/players is the hub; /public/players/rankings* and
      // /public/players/talents are the enumerated presets — anything else
      // nested under /public/players/ would be a per-player detail page.
      if (suffix.startsWith("/public/players/")) {
        expect(suffix).toMatch(/^\/public\/players\/(rankings|talents)/);
      }
    }
  });

  it("emits no duplicate URLs", () => {
    expect(new Set(urls).size).toBe(urls.length);
  });
});
