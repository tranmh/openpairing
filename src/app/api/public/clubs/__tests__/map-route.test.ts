import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { club: { findMany: vi.fn() } },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

import { db } from "@/lib/db";
import { GET as mapGet } from "../map/route";

const mockFindMany = vi.mocked(db.club.findMany);

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
});

function mapReq(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/public/clubs/map");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString());
}

function whereOf(callIndex = 0) {
  return (mockFindMany.mock.calls[callIndex][0] as { where: Record<string, unknown> }).where;
}

describe("GET /api/public/clubs/map", () => {
  test("only returns clubs with members AND coordinates", async () => {
    await mapGet(mapReq());
    expect(whereOf()).toMatchObject({
      memberCount: { gt: 0 },
      latitude: { not: null },
      longitude: { not: null },
    });
  });

  test("applies the same name/postcode/city filters as the directory", async () => {
    await mapGet(mapReq({ q: "Göppingen", postalCode: "730", city: "Stutt" }));
    expect(whereOf()).toMatchObject({
      name: { contains: "Göppingen", mode: "insensitive" },
      postalCode: { startsWith: "730" },
      city: { contains: "Stutt", mode: "insensitive" },
    });
  });

  test("ignores blank filters", async () => {
    await mapGet(mapReq({ q: "  ", city: "" }));
    const where = whereOf();
    expect(where).not.toHaveProperty("name");
    expect(where).not.toHaveProperty("city");
  });

  test("ignores a one-sided or unparseable bounding box (base coordinate filter stays)", async () => {
    await mapGet(mapReq({ minLat: "47", minLng: "abc", maxLng: "15" }));
    // minLat without maxLat and a NaN minLng must both fall back to the
    // "has coordinates" filter instead of producing a lopsided range.
    expect(whereOf()).toMatchObject({
      latitude: { not: null },
      longitude: { not: null },
    });
  });

  test("still supports a bounding-box filter", async () => {
    await mapGet(mapReq({ minLat: "47", maxLat: "55", minLng: "6", maxLng: "15" }));
    expect(whereOf()).toMatchObject({
      latitude: { gte: 47, lte: 55 },
      longitude: { gte: 6, lte: 15 },
    });
  });
});
