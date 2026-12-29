import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    club: {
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
import { consumeRateLimit } from "@/lib/rate-limit";
import { loadClubRoster } from "@/lib/clubs/load-club-roster";
import { GET } from "../[slugOrId]/export.json/route";

const mockFindFirst = vi.mocked(db.club.findFirst);
const mockRoster = vi.mocked(loadClubRoster);
const mockRateLimit = vi.mocked(consumeRateLimit);

beforeEach(() => {
  vi.clearAllMocks();
  mockRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

function req() {
  return new Request(
    "http://localhost/api/public/clubs/osg-baden-baden/export.json",
  );
}

const CLUB = {
  slug: "osg-baden-baden",
  name: "OSG Baden-Baden",
  clubKey: "vkz:00123",
  federation: "GER",
  zps: "00123",
  postalCode: "76530",
  city: "Baden-Baden",
  state: "BW",
  latitude: 48.76,
  longitude: 8.24,
  memberCount: 450,
  avgDwz: 1959,
  topDwz: 2841,
  avgElo: 2135,
  topElo: 2841,
  computedAt: new Date("2026-06-28T00:00:00.000Z"),
};

describe("GET /api/public/clubs/[slugOrId]/export.json", () => {
  test("returns 429 when rate limited", async () => {
    mockRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 12_000 });
    const res = await GET(req(), {
      params: Promise.resolve({ slugOrId: "osg-baden-baden" }),
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("12");
  });

  test("404 when the club is not found", async () => {
    mockFindFirst.mockResolvedValue(null as never);
    const res = await GET(req(), {
      params: Promise.resolve({ slugOrId: "missing" }),
    });
    expect(res.status).toBe(404);
  });

  test("forces a download of the club roster envelope, without clubKey", async () => {
    mockFindFirst.mockResolvedValue(CLUB as never);
    mockRoster.mockResolvedValue([
      { identityKey: "fide:1", name: "Carlsen,Magnus", dwz: 2841 },
      { identityKey: "fide:2", name: "Firouzja,Alireza", dwz: 2785 },
    ] as never);

    const res = await GET(req(), {
      params: Promise.resolve({ slugOrId: "osg-baden-baden" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="osg-baden-baden.json"',
    );
    expect(res.headers.get("Content-Type")).toContain("application/json");

    const body = await res.json();
    expect(body.kind).toBe("club-roster");
    expect(body.count).toBe(2);
    expect(body.filters).toMatchObject({ slug: "osg-baden-baden" });
    expect(body.data).toHaveLength(2);
    // clubKey is an internal grouping detail — never exposed.
    expect(JSON.stringify(body)).not.toContain("clubKey");
    expect(JSON.stringify(body)).not.toContain("vkz:00123");

    expect(mockRoster).toHaveBeenCalledWith({
      clubKey: "vkz:00123",
      name: "OSG Baden-Baden",
    });
    const where = (mockFindFirst.mock.calls[0][0] as { where: { OR: unknown[] } })
      .where;
    expect(where.OR).toEqual([
      { slug: "osg-baden-baden" },
      { id: "osg-baden-baden" },
    ]);
  });
});
