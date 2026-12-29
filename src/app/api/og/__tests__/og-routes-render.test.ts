import { describe, it, expect, vi, beforeEach } from "vitest";

// Satori (next/og) throws "Expected <div> to have explicit display: flex …" at
// RENDER time for any div whose children are not a single string — e.g.
// `<div>{a} text {b}</div>` compiles to an array of children. The error only
// surfaces when the response body is consumed, so these tests render each OG
// route to completion instead of just checking the status code.

const mockResolvePlayerOgData = vi.fn();
vi.mock("@/lib/public/resolve-player-profile", () => ({
  resolvePlayerOgData: (...a: unknown[]) => mockResolvePlayerOgData(...a),
}));

const mockLoadCompareOgData = vi.fn();
vi.mock("@/lib/public/compare-players", () => ({
  loadCompareOgData: (...a: unknown[]) => mockLoadCompareOgData(...a),
}));

const mockConsumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsumeRateLimit(...a),
}));

const mockBadgeFindUnique = vi.fn();
const mockHighlightFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    achievementBadge: { findUnique: (...a: unknown[]) => mockBadgeFindUnique(...a) },
    highlight: { findUnique: (...a: unknown[]) => mockHighlightFindUnique(...a) },
  },
}));

import { GET as playerGET } from "../player/[slugOrId]/route";
import { GET as badgeGET } from "../badge/[id]/route";
import { GET as highlightGET } from "../highlight/[id]/route";
import { GET as compareGET } from "../compare/route";

/** The TTLs the badge route already uses — the OG cards mirror them so a
 *  daily-changing rating is never declared immutable for a year. */
const SUCCESS_CACHE_CONTROL =
  "public, max-age=600, s-maxage=86400, stale-while-revalidate=604800";
const NOT_FOUND_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

async function renderToPng(res: Response): Promise<ArrayBuffer> {
  expect(res.status).toBe(200);
  const buf = await res.arrayBuffer();
  expect(buf.byteLength).toBeGreaterThan(0);
  return buf;
}

/** @vercel/og injects its own `cache-control` and spreads ours over it — assert
 *  the single, exact value so a case mismatch (which would COMMA-JOIN the two)
 *  can never slip through. */
function expectSuccessCaching(res: Response): void {
  expect(res.headers.get("cache-control")).toBe(SUCCESS_CACHE_CONTROL);
  expect(res.headers.get("cache-control")).not.toContain("immutable");
  expect(res.headers.get("cache-control")).not.toContain("31536000");
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

describe("GET /api/og/player/[slugOrId]", () => {
  it("renders the image for a player with tournament history", async () => {
    mockResolvePlayerOgData.mockResolvedValue({
      name: "Magnus Carlsen",
      tournaments: 3,
      games: 12,
      wins: 7,
      title: "GM",
      club: "Offerspill SK",
      primaryRating: { type: "FIDE_STANDARD", value: 2830 },
      secondaryRating: null,
      history: [
        { observedAt: new Date("2025-09-01"), rating: 2820 },
        { observedAt: new Date("2026-03-01"), rating: 2825 },
        { observedAt: new Date("2026-07-01"), rating: 2830 },
      ],
      trendDelta: 10,
      chip: { label: "#1 Weltrangliste" },
    });
    const res = await playerGET(new Request("http://test/api/og/player/x"), {
      params: Promise.resolve({ slugOrId: "x" }),
    });
    await renderToPng(res);
    expectSuccessCaching(res);
  });

  it("renders the image for a rating-list fallback player (key as name, zero counts)", async () => {
    // Mirrors resolvePlayerOgData step 5 for e.g. fide-702218.
    mockResolvePlayerOgData.mockResolvedValue({
      name: "fide-702218",
      tournaments: 0,
      games: 0,
      wins: 0,
      title: null,
      club: null,
      primaryRating: null,
      secondaryRating: null,
      history: [],
      trendDelta: null,
      chip: null,
    });
    const res = await playerGET(new Request("http://test/api/og/player/fide-702218"), {
      params: Promise.resolve({ slugOrId: "fide-702218" }),
    });
    await renderToPng(res);
  });

  it("returns a briefly cached 404 when the player does not resolve", async () => {
    mockResolvePlayerOgData.mockResolvedValue(null);
    const res = await playerGET(new Request("http://test/api/og/player/nope"), {
      params: Promise.resolve({ slugOrId: "nope" }),
    });
    expect(res.status).toBe(404);
    // Without this, a crawler storm of dead links hits the DB every time.
    expect(res.headers.get("cache-control")).toBe(NOT_FOUND_CACHE_CONTROL);
  });

  it("is NOT rate limited — it is linked from every profile's metadata", async () => {
    mockResolvePlayerOgData.mockResolvedValue(null);
    await playerGET(new Request("http://test/api/og/player/nope"), {
      params: Promise.resolve({ slugOrId: "nope" }),
    });
    expect(mockConsumeRateLimit).not.toHaveBeenCalled();
  });
});

describe("GET /api/og/compare", () => {
  const data = {
    a: { name: "Anna Example", rating: 2100, delta12m: 35 },
    b: { name: "Bert Beispiel", rating: 1980, delta12m: -12 },
    sharedType: "DWZ",
  };

  it("renders the versus card with the mirrored cache headers", async () => {
    mockLoadCompareOgData.mockResolvedValue(data);
    const res = await compareGET(
      new Request("http://test/api/og/compare?a=fide-1&b=fide-2"),
    );
    await renderToPng(res);
    expectSuccessCaching(res);
  });

  it("renders a side without a rating or a shared type", async () => {
    // Regression: a bare NUMBER child made Satori throw for every card that
    // HAD a rating; keep both branches (number / em dash) rendering.
    mockLoadCompareOgData.mockResolvedValue({
      a: { name: "Anna Example", rating: null, delta12m: null },
      b: { name: "Bert Beispiel", rating: 1980, delta12m: null },
      sharedType: null,
    });
    const res = await compareGET(
      new Request("http://test/api/og/compare?a=fide-1&b=fide-2"),
    );
    await renderToPng(res);
  });

  it("returns a briefly cached 404 when a side does not resolve", async () => {
    mockLoadCompareOgData.mockResolvedValue(null);
    const res = await compareGET(
      new Request("http://test/api/og/compare?a=nope&b=nope"),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(NOT_FOUND_CACHE_CONTROL);
  });

  it("rate limits per IP with the same budget as movers.json", async () => {
    mockLoadCompareOgData.mockResolvedValue(data);
    await compareGET(
      new Request("http://test/api/og/compare?a=fide-1&b=fide-2", {
        headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
      }),
    );
    expect(mockConsumeRateLimit).toHaveBeenCalledWith(
      "og-compare:203.0.113.9",
      60,
      60_000,
    );
  });

  it("429s before doing any work, and the 429 is never cached", async () => {
    mockConsumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 4200 });
    const res = await compareGET(
      new Request("http://test/api/og/compare?a=fide-1&b=fide-2"),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    // A long-lived 429 would outlive the window it enforces.
    expect(res.headers.get("cache-control")).toBe("no-store");
    // The expensive part (2× profile resolution + Satori) never ran.
    expect(mockLoadCompareOgData).not.toHaveBeenCalled();
  });
});

describe("GET /api/og/badge/[id]", () => {
  it("renders the badge image, cached like the sibling OG cards", async () => {
    mockBadgeFindUnique.mockResolvedValue({
      type: "PERFECT_SCORE",
      profile: { profileKey: "fide-1", displayName: "Vera", claimedByUserId: "u1", claimedByUser: { name: "Vera K." }, consent: "OPT_IN" },
    });
    const res = await badgeGET(new Request("http://test/api/og/badge/b1"), {
      params: Promise.resolve({ id: "b1" }),
    });
    expectSuccessCaching(res);
    await renderToPng(res);
  });

  // The player page shows shipped badges of claimed profiles only; the share
  // image does not show more.
  it.each([
    ["an unshipped type", { type: "GIANT_SLAYER", profile: { profileKey: "fide-1", displayName: "Vera", claimedByUserId: "u1", claimedByUser: null, consent: "OPT_IN" } }],
    ["an unclaimed profile", { type: "PERFECT_SCORE", profile: { profileKey: "fide-1", displayName: "Vera", claimedByUserId: null, claimedByUser: null, consent: "OPT_IN" } }],
    ["an email-keyed profile", { type: "PERFECT_SCORE", profile: { profileKey: "email-0123456789ab", displayName: "Vera", claimedByUserId: "u1", claimedByUser: null, consent: "OPT_IN" } }],
    ["a profile without consent", { type: "PERFECT_SCORE", profile: { profileKey: "fide-1", displayName: "Vera", claimedByUserId: "u1", claimedByUser: null, consent: "OPT_OUT" } }],
  ])("404 for %s, cached briefly", async (_label, badge) => {
    mockBadgeFindUnique.mockResolvedValue(badge);
    const res = await badgeGET(new Request("http://test/api/og/badge/b1"), {
      params: Promise.resolve({ id: "b1" }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(NOT_FOUND_CACHE_CONTROL);
  });
});

describe("GET /api/og/highlight/[id]", () => {
  const highlight = {
    type: "STREAK_5",
    player: {
      id: "p1",
      name: "Bob",
      club: "SC Test",
      ratingNational: 1900,
      tournament: { name: "Summer Cup" },
    },
  };

  it("renders the feed variant", async () => {
    mockHighlightFindUnique.mockResolvedValue(highlight);
    const res = await highlightGET(new Request("http://test/api/og/highlight/h1"), {
      params: Promise.resolve({ id: "h1" }),
    });
    await renderToPng(res);
  });

  it("renders the story variant without a club", async () => {
    mockHighlightFindUnique.mockResolvedValue({
      ...highlight,
      player: { ...highlight.player, club: null },
    });
    const res = await highlightGET(new Request("http://test/api/og/highlight/h1?v=story"), {
      params: Promise.resolve({ id: "h1" }),
    });
    await renderToPng(res);
  });
});
