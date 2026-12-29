/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Route-level coverage for the embeddable rating badge. The DB is mocked but
 * the real loader + real SVG builder run, so this also pins the wiring between
 * query params, rating type and the rendered badge.
 */

const mockProfileFindFirst = vi.fn();
const mockEntryFindMany = vi.fn();
const mockSnapshotFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findFirst: (...a: unknown[]) => mockProfileFindFirst(...a) },
    ratingListEntry: { findMany: (...a: unknown[]) => mockEntryFindMany(...a) },
    ratingHistorySnapshot: {
      findFirst: (...a: unknown[]) => mockSnapshotFindFirst(...a),
    },
  },
}));

import { GET } from "../[slugOrId]/badge.svg/route";

const DSB_SLUG = "dsb-10-029-1";
const FIDE_SLUG = "fide-1503014";

function call(slugOrId: string, query = "") {
  return GET(
    new Request(
      `http://localhost:3000/api/public/players/${slugOrId}/badge.svg${query}`,
    ),
    { params: Promise.resolve({ slugOrId }) },
  );
}

function dwzRow(rating = 1874) {
  return {
    name: "Mustermann, Max",
    rating,
    pkz: "10-029",
    fideId: "1503014",
    ratingList: { type: "DWZ" },
  };
}

function fideRow(rating = 1950) {
  return {
    name: "Mustermann, Max",
    rating,
    pkz: "10-029",
    fideId: "1503014",
    ratingList: { type: "FIDE_STANDARD" },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockProfileFindFirst.mockResolvedValue(null);
  mockEntryFindMany.mockResolvedValue([dwzRow(), fideRow()]);
  mockSnapshotFindFirst.mockResolvedValue(null);
});

describe("GET …/[slugOrId]/badge.svg", () => {
  it("serves an SVG with the image content type", async () => {
    const res = await call(DSB_SLUG);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
    const body = await res.text();
    expect(body.startsWith("<svg")).toBe(true);
    expect(body).toContain("Mustermann, Max");
  });

  it("caches for a day at the edge with stale-while-revalidate", async () => {
    const cacheControl = (await call(DSB_SLUG)).headers.get("Cache-Control");
    expect(cacheControl).toContain("public");
    expect(cacheControl).toContain("s-maxage=86400");
    expect(cacheControl).toContain("stale-while-revalidate");
  });

  it("is hotlinkable from any origin", async () => {
    const res = await call(DSB_SLUG);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    // nosniff comes from the global header block in next.config.ts — setting it
    // here as well would duplicate the header value.
    expect(res.headers.get("X-Content-Type-Options")).toBeNull();
  });

  it("defaults to DWZ for a DSB identity", async () => {
    expect(await (await call(DSB_SLUG)).text()).toContain("DWZ 1874");
  });

  it("defaults to Elo for a FIDE identity", async () => {
    expect(await (await call(FIDE_SLUG)).text()).toContain("Elo 1950");
  });

  it("defaults to Elo for a FIDE-only profile served under a vanity slug", async () => {
    // The URL segment ("magnus") parses as no profile key, so the default has
    // to come from the RESOLVED profileKey — otherwise the badge says "DWZ –".
    mockProfileFindFirst.mockResolvedValueOnce({
      profileKey: FIDE_SLUG,
      displayName: "Magnus C.",
      consent: "OPT_IN",
      claimedByUser: null,
    });
    mockEntryFindMany.mockResolvedValue([fideRow(2830)]);

    const body = await (await call("magnus")).text();
    expect(body).toContain("Elo 2830");
    expect(body).not.toContain("DWZ");
  });

  it("honours ?type=", async () => {
    expect(await (await call(DSB_SLUG, "?type=elo")).text()).toContain("Elo 1950");
  });

  it("falls back to the identity default for an unknown ?type=", async () => {
    expect(await (await call(DSB_SLUG, "?type=bullet")).text()).toContain(
      "DWZ 1874",
    );
  });

  it("renders '–' when the player has no rating of the requested type", async () => {
    mockEntryFindMany.mockResolvedValue([dwzRow()]);
    const body = await (await call(DSB_SLUG, "?type=blitz")).text();
    expect(body).toContain("Blitz –");
    expect((await call(DSB_SLUG, "?type=blitz")).status).toBe(200);
  });

  it("adds the trend segment when history is available", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1800 });
    const body = await (await call(DSB_SLUG)).text();
    expect(body).toContain("▲74");
  });

  it("skips the trend (and its query) for ?trend=0", async () => {
    mockSnapshotFindFirst.mockResolvedValue({ rating: 1800 });
    const body = await (await call(DSB_SLUG, "?trend=0")).text();
    expect(body).not.toContain("▲");
    expect(mockSnapshotFindFirst).not.toHaveBeenCalled();
  });

  it("supports ?style=flat-square", async () => {
    const body = await (await call(DSB_SLUG, "?style=flat-square")).text();
    expect(body).not.toContain('rx="3"');
  });

  it("404s with a JSON error for an unknown player", async () => {
    mockEntryFindMany.mockResolvedValue([]);
    const res = await call("dsb-99-999-9");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "apiError.playerNotFound" });
  });

  it("404s for an opted-out profile", async () => {
    mockProfileFindFirst.mockResolvedValue({
      profileKey: DSB_SLUG,
      displayName: "Max Mustermann",
      consent: "OPT_OUT",
      claimedByUser: null,
    });
    expect((await call(DSB_SLUG)).status).toBe(404);
  });

  it("caches 404s briefly so a broken embed cannot hammer the DB", async () => {
    mockEntryFindMany.mockResolvedValue([]);
    const res = await call("dsb-99-999-9");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=300");
  });

  it("escapes a hostile player name instead of emitting markup", async () => {
    mockEntryFindMany.mockResolvedValue([
      { ...dwzRow(), name: '<script>alert("x")</script>' },
    ]);
    const body = await (await call(DSB_SLUG)).text();
    expect(body).not.toContain("<script");
    expect(body).toContain("&lt;script&gt;");
  });

  it("500s with a JSON error when the lookup blows up", async () => {
    mockProfileFindFirst.mockRejectedValue(new Error("db down"));
    const res = await call(DSB_SLUG);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
  });
});
