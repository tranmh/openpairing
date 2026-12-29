import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindMany = vi.fn();
const mockCount = vi.fn();
const mockGroupBy = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
    },
  },
}));

import { GET } from "../tournaments/route";

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
  mockGroupBy.mockResolvedValue([]);
});

function url(qs: string): Request {
  return new Request(`http://localhost/api/public/tournaments?${qs}`);
}

describe("GET /api/public/tournaments — cache headers", () => {
  it("emits a Cache-Control header with s-maxage so a CDN can absorb reader spikes", async () => {
    const res = await GET(url(""));
    const cc = res.headers.get("Cache-Control");
    // Without this, every reader hits Postgres directly — the route currently
    // issues 4 queries per request (findMany + count + 2× groupBy).
    expect(cc).toBeTruthy();
    expect(cc).toMatch(/s-maxage=\d+/);
  });

  it("uses stale-while-revalidate for graceful degradation", async () => {
    const res = await GET(url(""));
    const cc = res.headers.get("Cache-Control")!;
    expect(cc).toMatch(/stale-while-revalidate/);
  });
});
