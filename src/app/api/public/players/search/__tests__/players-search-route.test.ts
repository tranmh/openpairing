import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(),
}));

vi.mock("@/lib/rating-lists/search-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rating-lists/search-query")>();
  return { ...actual, searchRatingEntries: vi.fn() };
});

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/legacy-archive/queries", () => ({
  findLegacyPersons: vi.fn(),
}));

import { consumeRateLimit } from "@/lib/rate-limit";
import { searchRatingEntries } from "@/lib/rating-lists/search-query";
import { findLegacyPersons } from "@/lib/legacy-archive/queries";
import { GET } from "../route";

const mockRl = vi.mocked(consumeRateLimit);
const mockSearch = vi.mocked(searchRatingEntries);
const mockLegacy = vi.mocked(findLegacyPersons);

beforeEach(() => {
  vi.clearAllMocks();
  mockRl.mockResolvedValue({ allowed: true, retryAfterMs: 0 } as never);
  mockSearch.mockResolvedValue({ entries: [], hasMore: false });
  mockLegacy.mockResolvedValue([]);
});

function req(params: Record<string, string>) {
  const url = new URL("http://localhost/api/public/players/search");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString());
}

describe("GET /api/public/players/search", () => {
  test("429 when rate limited", async () => {
    mockRl.mockResolvedValue({ allowed: false, retryAfterMs: 5000 } as never);
    const res = await GET(req({ q: "Weber" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("400 for too-short term", async () => {
    const res = await GET(req({ q: "W" }));
    expect(res.status).toBe(400);
  });

  test("400 for invalid type", async () => {
    const res = await GET(req({ q: "Weber", type: "NOPE" }));
    expect(res.status).toBe(400);
  });

  test("delegates to the shared search and returns merged entries", async () => {
    mockSearch.mockResolvedValue({
      entries: [{ identityKey: "fide:1" }] as never,
      hasMore: false,
    });
    const res = await GET(req({ q: "Weber" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.entries).toHaveLength(1);
  });

  test("clamps the public limit to 50", async () => {
    await GET(req({ q: "Weber", limit: "400" }));
    const passed = mockSearch.mock.calls[0][0];
    expect(passed.limit).toBe(50);
  });

  // Batch 20 additions — pagination contract on the external-pool search
  // (DSB/FIDE lists): page params must reach the shared core untouched and
  // the hasMore flag must survive to the client (no silent truncation).
  test("forwards offset so pages beyond the first are reachable", async () => {
    await GET(req({ q: "Weber", offset: "150" }));
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ offset: 150 });
  });

  test("negative/garbage offset degrades to 0 instead of crashing or filtering", async () => {
    await GET(req({ q: "Weber", offset: "-5" }));
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ offset: 0 });

    await GET(req({ q: "Weber", offset: "abc" }));
    expect(mockSearch.mock.calls[1][0]).toMatchObject({ offset: 0 });
  });

  test("passes hasMore through so the UI can offer the next page", async () => {
    mockSearch.mockResolvedValue({ entries: [], hasMore: true });
    const res = await GET(req({ q: "Weber" }));
    const body = await res.json();
    expect(body.hasMore).toBe(true);
  });

  test("page beyond the last answers an empty page with hasMore false — not an error", async () => {
    mockSearch.mockResolvedValue({ entries: [], hasMore: false });
    const res = await GET(req({ q: "Weber", offset: "99999" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toEqual({ entries: [], hasMore: false });
  });

  test("club-only search satisfies the min-length gate (q may be empty)", async () => {
    const res = await GET(req({ club: "SV Altbach" }));
    expect(res.status).toBe(200);
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ q: "", club: "SV Altbach" });
  });

  test("1-char q + 1-char club is rejected as too short", async () => {
    const res = await GET(req({ q: "W", club: "A" }));
    expect(res.status).toBe(400);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("unicode query (2 chars incl. umlaut/CJK) passes the length gate verbatim", async () => {
    for (const q of ["Öz", "李明"]) {
      const res = await GET(req({ q }));
      expect(res.status).toBe(200);
    }
    expect(mockSearch.mock.calls[0][0]).toMatchObject({ q: "Öz" });
    expect(mockSearch.mock.calls[1][0]).toMatchObject({ q: "李明" });
  });

  // DWZ-archive fallback: people who left the current lists still surface.
  test("tops the page up from the archive when the live lists left room", async () => {
    mockLegacy.mockResolvedValue([
      {
        pkz: "10-029-00123",
        name: "Weber",
        vorname: "Klaus",
        title: null,
        fideId: null,
        birthYear: 1964,
        nation: "GER",
        sex: "M",
      },
    ]);
    const res = await GET(req({ q: "Weber" }));
    const body = await res.json();
    expect(mockLegacy.mock.calls[0][0]).toMatchObject({ q: "Weber", limit: 50 });
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0].legacy).toBe(true);
  });

  test("does not query the archive when the live lists filled the page", async () => {
    mockSearch.mockResolvedValue({
      entries: Array.from({ length: 50 }, (_, i) => ({
        identityKey: `pkz:${i}`,
      })) as never,
      hasMore: true,
    });
    await GET(req({ q: "Weber" }));
    expect(mockLegacy).not.toHaveBeenCalled();
  });

  test("does not query the archive on later pages (legacy rows are not paged)", async () => {
    await GET(req({ q: "Weber", offset: "50" }));
    expect(mockLegacy).not.toHaveBeenCalled();
  });

  test("club-only search does not hit the archive (no club data there)", async () => {
    await GET(req({ club: "SV Altbach" }));
    expect(mockLegacy).not.toHaveBeenCalled();
  });

  test("rate-limit key is scoped to the caller's IP (first x-forwarded-for hop)", async () => {
    const url = new URL("http://localhost/api/public/players/search?q=Weber");
    await GET(
      new Request(url.toString(), {
        headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
      }),
    );
    expect(mockRl.mock.calls[0][0]).toContain("203.0.113.5");
    expect(mockRl.mock.calls[0][0]).not.toContain("10.0.0.1");
  });
});
