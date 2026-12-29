import { describe, it, expect, vi, beforeEach } from "vitest";

const mockConsume = vi.fn();
const mockFindMany = vi.fn();

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsume(...a),
}));
vi.mock("@/lib/db", () => ({
  db: { club: { findMany: (...a: unknown[]) => mockFindMany(...a) } },
}));

import { GET } from "../clubs/export.json/route";

function req(qs = ""): Request {
  return new Request(`http://localhost/api/public/clubs/export.json${qs ? `?${qs}` : ""}`, {
    headers: { "x-forwarded-for": "9.9.9.9" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockFindMany.mockResolvedValue([]);
});

describe("GET /api/public/clubs/export.json", () => {
  it("rate-limits per IP and short-circuits with 429 before any DB query", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 30_000 });
    const res = await GET(req());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockConsume).toHaveBeenCalledWith("clubs-export:9.9.9.9", expect.any(Number), expect.any(Number));
  });

  it("returns a forced-download JSON envelope echoing the filters + sort", async () => {
    mockFindMany.mockResolvedValue([
      { slug: "sc-x", name: "SC X", city: "Berlin", memberCount: 10 },
    ]);
    const res = await GET(req("q=SC&city=Berlin&sort=name_asc"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="clubs.json"');
    expect(res.headers.get("Content-Type")).toContain("application/json");

    const body = await res.json();
    expect(body.kind).toBe("clubs");
    expect(body.filters).toEqual({ q: "SC", postalCode: "", city: "Berlin", sort: "name_asc" });
    expect(body.count).toBe(1);
    expect(body.capped).toBe(false);
    expect(body.data[0].slug).toBe("sc-x");
  });

  it("applies the directory where-clause and sort to the query", async () => {
    await GET(req("q=Bayern&postalCode=80&sort=avgElo_desc"));
    const arg = mockFindMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
      orderBy: unknown;
    };
    expect(arg.where.memberCount).toEqual({ gt: 0 });
    expect(arg.where.name).toEqual({ contains: "Bayern", mode: "insensitive" });
    expect(arg.where.postalCode).toEqual({ startsWith: "80" });
    expect(arg.orderBy).toEqual([{ avgElo: "desc" }, { name: "asc" }]);
  });

  it("sets capped=true and trims to the cap when more rows match", async () => {
    // Route fetches CAP+1 to detect clipping; simulate that overflow.
    const rows = Array.from({ length: 5001 }, (_, i) => ({ slug: `c${i}` }));
    mockFindMany.mockResolvedValue(rows);
    const res = await GET(req());
    const body = await res.json();
    expect(body.capped).toBe(true);
    expect(body.count).toBe(5000);
    expect(body.data).toHaveLength(5000);
  });
});
