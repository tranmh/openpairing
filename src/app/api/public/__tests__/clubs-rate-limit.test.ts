import { describe, it, expect, vi, beforeEach } from "vitest";

const mockConsume = vi.fn();
const mockCount = vi.fn();
const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();
const mockLoadRoster = vi.fn();
const mockGetStats = vi.fn();

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsume(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    club: {
      count: (...a: unknown[]) => mockCount(...a),
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
    },
  },
}));
vi.mock("@/lib/clubs/load-club-roster", () => ({
  loadClubRoster: (...a: unknown[]) => mockLoadRoster(...a),
}));
vi.mock("@/lib/clubs/rating-stats", () => ({
  getRatingStats: (...a: unknown[]) => mockGetStats(...a),
}));

import { GET as directoryGET } from "../clubs/route";
import { GET as profileGET } from "../clubs/[slugOrId]/route";
import { GET as statsGET } from "../clubs/stats/route";
import { GET as mapGET } from "../clubs/map/route";

function request(path: string, ip = "1.2.3.4"): Request {
  return new Request(`http://localhost${path}`, { headers: { "x-forwarded-for": ip } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockCount.mockResolvedValue(0);
  mockFindMany.mockResolvedValue([]);
  mockFindFirst.mockResolvedValue({ slug: "x", name: "X", clubKey: "k" });
  mockLoadRoster.mockResolvedValue([]);
  mockGetStats.mockResolvedValue({ headline: {} });
});

const CASES = [
  {
    name: "directory",
    key: "clubs-directory",
    run: () => directoryGET(request("/api/public/clubs")),
  },
  {
    name: "profile",
    key: "clubs-profile",
    run: () =>
      profileGET(request("/api/public/clubs/sc-x"), {
        params: Promise.resolve({ slugOrId: "sc-x" }),
      }),
  },
  {
    name: "stats",
    key: "clubs-stats",
    run: () => statsGET(request("/api/public/clubs/stats")),
  },
  {
    name: "map",
    key: "clubs-map",
    run: () => mapGET(request("/api/public/clubs/map")),
  },
];

describe("public club routes are rate-limited per IP", () => {
  for (const c of CASES) {
    it(`${c.name}: returns 429 with Retry-After when the limit is exceeded`, async () => {
      mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 45_000 });
      const res = await c.run();
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("45");
      expect(mockConsume).toHaveBeenCalledWith(
        `${c.key}:1.2.3.4`,
        expect.any(Number),
        expect.any(Number),
      );
    });

    it(`${c.name}: proceeds (200) when allowed`, async () => {
      mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
      const res = await c.run();
      expect(res.status).toBe(200);
    });
  }
});
