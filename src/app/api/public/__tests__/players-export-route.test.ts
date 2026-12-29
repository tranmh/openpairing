import { describe, it, expect, vi, beforeEach } from "vitest";

const mockConsume = vi.fn();
const mockSearch = vi.fn();

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsume(...a),
}));
// Keep the real parse/validation helpers; stub only the DB-backed search.
vi.mock("@/lib/rating-lists/search-query", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/rating-lists/search-query")>();
  return { ...actual, searchRatingEntries: (...a: unknown[]) => mockSearch(...a) };
});

import { GET } from "../players/export.json/route";

function req(qs = ""): Request {
  return new Request(`http://localhost/api/public/players/export.json${qs ? `?${qs}` : ""}`, {
    headers: { "x-forwarded-for": "5.5.5.5" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockSearch.mockResolvedValue({ entries: [], hasMore: false });
});

describe("GET /api/public/players/export.json", () => {
  it("rate-limits per IP with a 429 before searching", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 12_000 });
    const res = await GET(req("q=Mustermann"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("12");
    expect(mockSearch).not.toHaveBeenCalled();
    expect(mockConsume).toHaveBeenCalledWith("players-export:5.5.5.5", expect.any(Number), expect.any(Number));
  });

  it("rejects too-short terms with 400 (mirrors the search route)", async () => {
    const res = await GET(req("q=a"));
    expect(res.status).toBe(400);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("rejects an unknown type filter with 400 (mirrors the search route)", async () => {
    const res = await GET(req("q=Mustermann&type=FIDE_BULLET"));
    expect(res.status).toBe(400);
    const body = await res.json();
    // No next-intl mock in this suite: the fallback resolver echoes the
    // namespaced key, so match on the key name.
    expect(body.error).toContain("invalidTypeFilter");
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("clamps the limit to the public cap of 50", async () => {
    await GET(req("q=Mustermann&limit=500"));
    const params = mockSearch.mock.calls[0]![0] as { limit: number };
    expect(params.limit).toBe(50);
  });

  it("returns a forced-download envelope; capped reflects hasMore", async () => {
    mockSearch.mockResolvedValue({
      entries: [{ identityKey: "k1", name: "Mustermann, Max" }],
      hasMore: true,
    });
    const res = await GET(req("q=Mustermann&club=SC"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="players.json"');

    const body = await res.json();
    expect(body.kind).toBe("players");
    expect(body.filters).toEqual({ q: "Mustermann", club: "SC", type: null });
    expect(body.count).toBe(1);
    expect(body.capped).toBe(true);
    expect(body.data[0].identityKey).toBe("k1");
  });
});
