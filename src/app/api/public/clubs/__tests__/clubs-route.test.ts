import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    club: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

vi.mock("@/lib/clubs/load-club-roster", () => ({
  loadClubRoster: vi.fn(async () => []),
}));

import { db } from "@/lib/db";
import { loadClubRoster } from "@/lib/clubs/load-club-roster";
import { GET as listGet } from "../route";
import { GET as detailGet } from "../[slugOrId]/route";

const mockCount = vi.mocked(db.club.count);
const mockFindMany = vi.mocked(db.club.findMany);
const mockFindFirst = vi.mocked(db.club.findFirst);
const mockRoster = vi.mocked(loadClubRoster);

beforeEach(() => {
  vi.clearAllMocks();
  mockCount.mockResolvedValue(0 as never);
  mockFindMany.mockResolvedValue([] as never);
});

function listReq(params: Record<string, string>) {
  const url = new URL("http://localhost/api/public/clubs");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString());
}

describe("GET /api/public/clubs", () => {
  test("only returns clubs with members", async () => {
    await listGet(listReq({}));
    const call = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(call.where).toMatchObject({ memberCount: { gt: 0 } });
  });

  test("applies name, postcode and city filters", async () => {
    await listGet(listReq({ q: "Göppingen", postalCode: "730", city: "Stutt" }));
    const call = mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(call.where).toMatchObject({
      name: { contains: "Göppingen", mode: "insensitive" },
      postalCode: { startsWith: "730" },
      city: { contains: "Stutt", mode: "insensitive" },
    });
  });

  test("defaults to members_desc sort; honors a valid sort", async () => {
    await listGet(listReq({}));
    let call = mockFindMany.mock.calls[0][0] as { orderBy: unknown };
    expect(call.orderBy).toEqual([{ memberCount: "desc" }, { name: "asc" }]);

    await listGet(listReq({ sort: "avgElo_desc" }));
    call = mockFindMany.mock.calls[1][0] as { orderBy: unknown };
    expect(call.orderBy).toEqual([{ avgElo: "desc" }, { name: "asc" }]);
  });

  test("falls back to default for an invalid sort", async () => {
    await listGet(listReq({ sort: "bogus" }));
    const call = mockFindMany.mock.calls[0][0] as { orderBy: unknown };
    expect(call.orderBy).toEqual([{ memberCount: "desc" }, { name: "asc" }]);
  });

  test("paginates and reports hasMore", async () => {
    mockCount.mockResolvedValue(100 as never);
    const res = await listGet(listReq({ page: "2", pageSize: "10" }));
    const body = await res.json();
    expect(body).toMatchObject({ total: 100, page: 2, pageSize: 10, hasMore: true });
    const call = mockFindMany.mock.calls[0][0] as { skip: number; take: number };
    expect(call).toMatchObject({ skip: 10, take: 10 });
  });

  test("clamps page size to the max", async () => {
    await listGet(listReq({ pageSize: "9999" }));
    const call = mockFindMany.mock.calls[0][0] as { take: number };
    expect(call.take).toBe(100);
  });
});

describe("GET /api/public/clubs/[slugOrId]", () => {
  function detailReq() {
    return new Request("http://localhost/api/public/clubs/sc-goeppingen");
  }

  test("404 when the club is not found", async () => {
    mockFindFirst.mockResolvedValue(null as never);
    const res = await detailGet(detailReq(), {
      params: Promise.resolve({ slugOrId: "missing" }),
    });
    expect(res.status).toBe(404);
  });

  test("resolves by slug or id and returns club + roster without clubKey", async () => {
    mockFindFirst.mockResolvedValue({
      slug: "sc-goeppingen",
      name: "SC Göppingen",
      clubKey: "vkz:12345",
      federation: "GER",
      zps: "12345",
      postalCode: "73033",
      city: "Göppingen",
      state: "BW",
      latitude: 48.7,
      longitude: 9.65,
      memberCount: 42,
      avgDwz: 1600,
      topDwz: 2200,
      avgElo: 1700,
      topElo: 2300,
      computedAt: new Date(),
    } as never);
    mockRoster.mockResolvedValue([{ identityKey: "fide:1", name: "A" }] as never);

    const res = await detailGet(detailReq(), {
      params: Promise.resolve({ slugOrId: "sc-goeppingen" }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.club).not.toHaveProperty("clubKey");
    expect(body.club).toMatchObject({ slug: "sc-goeppingen", memberCount: 42 });
    expect(body.roster).toHaveLength(1);
    expect(mockRoster).toHaveBeenCalledWith({ clubKey: "vkz:12345", name: "SC Göppingen" });

    const where = (mockFindFirst.mock.calls[0][0] as { where: { OR: unknown[] } }).where;
    expect(where.OR).toEqual([{ slug: "sc-goeppingen" }, { id: "sc-goeppingen" }]);
  });
});
