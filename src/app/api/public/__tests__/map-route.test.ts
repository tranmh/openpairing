import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindMany = vi.fn();
const mockCount = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
    },
  },
}));

// What is live has its own tests (src/lib/public/__tests__/load-live.pglite.test.ts).
vi.mock("@/lib/public/load-live", () => ({ loadLiveTournamentIds: async () => new Set() }));

import { GET } from "../tournaments/map/route";
import { wholeStatusWhere } from "@/lib/main-tournament/where";
import { MAP_CAP } from "@/lib/landing/map-data";

function url(qs: string): Request {
  return new Request(`http://localhost/api/public/tournaments/map${qs ? `?${qs}` : ""}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
});

describe("GET /api/public/tournaments/map", () => {
  it("requires coordinates and reflects status/type filters in the where clause", async () => {
    await GET(url("status=IN_PROGRESS&type=SWISS"));
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const arg = mockFindMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
      take: number;
    };
    expect(arg.where.latitude).toEqual({ not: null });
    expect(arg.where.longitude).toEqual({ not: null });
    expect(arg.where.AND).toEqual(wholeStatusWhere(["IN_PROGRESS"]));
    expect(arg.where.type).toEqual({ in: ["SWISS"] });
  });

  it("caps the query at MAP_CAP", async () => {
    await GET(url(""));
    const arg = mockFindMany.mock.calls[0]![0] as { take: number };
    expect(arg.take).toBe(MAP_CAP);
  });

  it("passes the q filter as an OR over name/location/organizer", async () => {
    await GET(url("q=berlin"));
    const arg = mockFindMany.mock.calls[0]![0] as { where: { OR?: unknown[] } };
    expect(arg.where.OR).toEqual([
      { name: { contains: "berlin", mode: "insensitive" } },
      { location: { contains: "berlin", mode: "insensitive" } },
      { organizer: { contains: "berlin", mode: "insensitive" } },
    ]);
  });

  it("projects rows to map points and reports capped=false when nothing is clipped", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        name: "Spring Open",
        publicSlug: "spring-open",
        latitude: 52.52,
        longitude: 13.405,
        status: "IN_PROGRESS",
        type: "SWISS",
      },
    ]);
    mockCount.mockResolvedValue(1);

    const res = await GET(url(""));
    const body = await res.json();
    expect(body.returned).toBe(1);
    expect(body.matched).toBe(1);
    expect(body.capped).toBe(false);
    expect(body.points).toHaveLength(1);
    expect(body.points[0]).toMatchObject({
      id: "t1",
      slug: "spring-open",
      lat: 52.52,
      lng: 13.405,
    });
  });

  it("reports capped=true when the total exceeds the returned rows", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        name: "A",
        publicSlug: null,
        latitude: 1,
        longitude: 2,
        status: "SETUP",
        type: "SWISS",
      },
    ]);
    mockCount.mockResolvedValue(5000);

    const res = await GET(url(""));
    const body = await res.json();
    expect(body.returned).toBe(1);
    expect(body.matched).toBe(5000);
    expect(body.capped).toBe(true);
  });

  it("emits the CDN Cache-Control header", async () => {
    const res = await GET(url(""));
    expect(res.headers.get("Cache-Control")).toBe(
      "public, s-maxage=60, stale-while-revalidate=300",
    );
  });
});
