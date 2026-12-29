import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/rating-lists/dwz-search", () => ({
  searchDwzLocal: vi.fn(),
}));

const mockConsume = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsume(...args),
}));

import { searchDwzLocal } from "@/lib/rating-lists/dwz-search";
import { GET } from "../route";

const mockSearch = vi.mocked(searchDwzLocal);

beforeEach(() => {
  vi.clearAllMocks();
  // Default: rate limit allows the request through.
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

function req(params: Record<string, string>) {
  const url = new URL("http://localhost/api/public/dwz/search");
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return new Request(url.toString());
}

describe("GET /api/public/dwz/search", () => {
  test("400 when neither q nor club provided", async () => {
    const res = await GET(req({}));
    expect(res.status).toBe(400);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  test("400 when q and club both too short", async () => {
    const res = await GET(req({ q: "W", club: "A" }));
    expect(res.status).toBe(400);
  });

  test("accepts club-only search", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    const res = await GET(req({ club: "Altbach" }));
    expect(res.status).toBe(200);

    expect(mockSearch).toHaveBeenCalledWith(
      "",
      expect.objectContaining({ club: "Altbach", limit: 50, offset: 0 }),
    );
  });

  test("accepts q-only search (backwards compatible)", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    const res = await GET(req({ q: "Weber" }));
    expect(res.status).toBe(200);
    expect(mockSearch).toHaveBeenCalledWith(
      "Weber",
      expect.objectContaining({ club: "", limit: 50, offset: 0 }),
    );
  });

  test("forwards q + club together", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    await GET(req({ q: "Wolf", club: "Altbach" }));
    expect(mockSearch).toHaveBeenCalledWith(
      "Wolf",
      expect.objectContaining({ club: "Altbach" }),
    );
  });

  test("limit defaults to 50", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    await GET(req({ q: "Weber" }));
    expect(mockSearch).toHaveBeenCalledWith(
      "Weber",
      expect.objectContaining({ limit: 50 }),
    );
  });

  test("limit clamped to max 50 for unauthenticated callers", async () => {
    // Was 400. Tightened to 50 in the security audit (the public endpoint
    // is unauthed; large limits = scrape/DoS surface). Internal arbiter UIs
    // that legitimately need more should be moved behind auth.
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    await GET(req({ q: "Weber", limit: "99999" }));
    expect(mockSearch).toHaveBeenCalledWith(
      "Weber",
      expect.objectContaining({ limit: 50 }),
    );
  });

  test("returns 429 when the per-IP rate limiter denies", async () => {
    mockConsume.mockResolvedValueOnce({ allowed: false, retryAfterMs: 30_000 });
    const res = await GET(req({ q: "Weber" }));
    expect(res.status).toBe(429);
    expect(mockSearch).not.toHaveBeenCalled();
  });




  test("offset honored", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    await GET(req({ q: "Weber", offset: "100" }));
    expect(mockSearch).toHaveBeenCalledWith(
      "Weber",
      expect.objectContaining({ offset: 100 }),
    );
  });

  test("returns available=false when no DWZ list", async () => {
    mockSearch.mockResolvedValue(null);

    const res = await GET(req({ q: "Weber" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ players: [], total: 0, available: false });
  });

  // Batch 20 additions — clamp edges + unicode on the external-pool search.
  test("negative offset clamps to 0, limit 0 clamps to 1", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    await GET(req({ q: "Weber", offset: "-10", limit: "0" }));
    expect(mockSearch).toHaveBeenCalledWith(
      "Weber",
      expect.objectContaining({ offset: 0, limit: 1 }),
    );
  });

  test("page beyond the last answers an empty page with the true total (no error)", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 12 });

    const res = await GET(req({ q: "Weber", offset: "5000" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ players: [], total: 12, available: true });
  });

  test("2-char unicode query passes the length gate verbatim", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });

    const res = await GET(req({ q: "Öz" }));
    expect(res.status).toBe(200);
    expect(mockSearch).toHaveBeenCalledWith("Öz", expect.anything());
  });

  test("rate-limit key is scoped to the caller's IP (first x-forwarded-for hop)", async () => {
    mockSearch.mockResolvedValue({ players: [], total: 0 });
    const url = new URL("http://localhost/api/public/dwz/search?q=Weber");
    await GET(
      new Request(url.toString(), {
        headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
      }),
    );
    expect(mockConsume.mock.calls[0][0]).toBe("dwz-search:203.0.113.5");
  });

  test("returns { players, total, available: true } on success", async () => {
    mockSearch.mockResolvedValue({
      players: [
        {
          id: "x",
          name: "Wolf,Peter",
          dwz: 1526,
          club: "SV Altbach e.V.",
          fideId: null,
          nationalId: null,
          birthDate: null,
          federation: null,
          sex: null,
          pkz: null,
          dwzIndex: null,
          membershipActive: true,
        },
      ],
      total: 2,
    });

    const res = await GET(req({ q: "Wolf", club: "Altbach" }));
    const body = await res.json();

    expect(body.available).toBe(true);
    expect(body.total).toBe(2);
    expect(body.players).toHaveLength(1);
  });
});
