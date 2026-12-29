/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { listPresetSlugs } from "@/lib/rankings/presets";
import sitemap, { toolPages, playerProfileUrl, MAX_PLAYER_URLS } from "../sitemap";
import * as sitemapModule from "../sitemap";

const mockFindMany = vi.mocked(db.playerProfile.findMany);
const base = getServerBaseUrl();

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
});

describe("route segment config", () => {
  test("is force-dynamic so `next build` never prerenders it — Docker image builds have no DB (P1001 killed the deploy preflight on 2026-07-28)", () => {
    expect(sitemapModule.dynamic).toBe("force-dynamic");
  });

  test("exports no `revalidate` — ISR would reintroduce the build-time prerender", () => {
    expect("revalidate" in sitemapModule).toBe(false);
  });
});

describe("toolPages (pure)", () => {
  const entries = toolPages(base);
  const suffixes = entries.map((e) => e.url.slice(base.length));

  test("includes the players hub, rankings index, talents, and the other tool pages", () => {
    expect(suffixes).toContain("/public/players");
    expect(suffixes).toContain("/public/players/rankings");
    expect(suffixes).toContain("/public/players/talents");
    expect(suffixes).toContain("/public/players/movers");
    expect(suffixes).toContain("/public/players/percentile-map");
    expect(suffixes).toContain("/public/players/milestones");
    expect(suffixes).toContain("/public/players/talent-index");
    expect(suffixes).toContain("/public/players/perf-gap");
  });

  test("includes one entry per ranking preset slug", () => {
    const presetSlugs = listPresetSlugs();
    expect(presetSlugs.length).toBeGreaterThan(0);
    for (const slug of presetSlugs) {
      expect(suffixes).toContain(`/public/players/rankings/${slug}`);
    }
  });

  test("emits no duplicate URLs", () => {
    const urls = entries.map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  test("every URL is anchored to the server base URL", () => {
    for (const entry of entries) {
      expect(entry.url.startsWith(base)).toBe(true);
    }
  });
});

describe("playerProfileUrl (pure)", () => {
  test("prefers the publicSlug when the profile has claimed one", () => {
    const url = playerProfileUrl(base, { profileKey: "fide-12991295", publicSlug: "max-mustermann" });
    expect(url).toBe(`${base}/public/players/max-mustermann`);
  });

  test("falls back to the profileKey when there is no publicSlug", () => {
    const url = playerProfileUrl(base, { profileKey: "fide-12991295", publicSlug: null });
    expect(url).toBe(`${base}/public/players/fide-12991295`);
  });
});

describe("sitemap() (default export)", () => {
  test("queries only OPT_IN PlayerProfile rows — the indexable set per generateMetadata's robots logic", async () => {
    await sitemap();
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const where = mockFindMany.mock.calls[0][0]?.where as { consent?: string };
    expect(where.consent).toBe("OPT_IN");
  });

  test("caps the player-profile query at MAX_PLAYER_URLS (5000), no silent unbounded scan", async () => {
    await sitemap();
    const call = mockFindMany.mock.calls[0][0] as { take?: number };
    expect(call.take).toBe(MAX_PLAYER_URLS);
    expect(MAX_PLAYER_URLS).toBe(5000);
  });

  test("maps each OPT_IN profile to a URL, preferring publicSlug", async () => {
    mockFindMany.mockResolvedValue([
      { profileKey: "fide-1", publicSlug: "alice", updatedAt: new Date("2026-01-01") },
      { profileKey: "dsb-10-029-3", publicSlug: null, updatedAt: new Date("2026-02-01") },
    ] as any); // eslint-disable-line @typescript-eslint/no-explicit-any

    const entries = await sitemap();
    const suffixes = entries.map((e) => e.url.slice(base.length));
    expect(suffixes).toContain("/public/players/alice");
    expect(suffixes).toContain("/public/players/dsb-10-029-3");
  });

  test("includes both the tool pages and the player-profile URLs", async () => {
    mockFindMany.mockResolvedValue([
      { profileKey: "fide-1", publicSlug: "alice", updatedAt: new Date() },
    ] as any); // eslint-disable-line @typescript-eslint/no-explicit-any

    const entries = await sitemap();
    const suffixes = entries.map((e) => e.url.slice(base.length));
    expect(suffixes).toContain("/public/players/rankings");
    expect(suffixes).toContain("/public/players/alice");
  });

  test("emits no duplicate URLs even with tool pages + player profiles combined", async () => {
    mockFindMany.mockResolvedValue([
      { profileKey: "fide-1", publicSlug: "alice", updatedAt: new Date() },
    ] as any); // eslint-disable-line @typescript-eslint/no-explicit-any

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
  });
});
