import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/legacy-archive/rate-limit", () => ({
  checkArchiveRateLimit: vi.fn(),
}));

vi.mock("@/lib/legacy-archive/queries", () => ({
  listArchiveTournaments: vi.fn(),
  getArchiveTournament: vi.fn(),
  getArchivePlayer: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { checkArchiveRateLimit } from "@/lib/legacy-archive/rate-limit";
import {
  listArchiveTournaments,
  getArchiveTournament,
  getArchivePlayer,
} from "@/lib/legacy-archive/queries";
import { GET as listGET } from "../tournaments/route";
import { GET as detailGET } from "../tournaments/[id]/route";
import { GET as playerGET } from "../players/[pkz]/route";

const mockRl = vi.mocked(checkArchiveRateLimit);
const mockList = vi.mocked(listArchiveTournaments);
const mockDetail = vi.mocked(getArchiveTournament);
const mockPlayer = vi.mocked(getArchivePlayer);

const EMPTY_LIST = {
  tournaments: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 0,
  hasMore: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRl.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  mockList.mockResolvedValue(EMPTY_LIST);
  mockDetail.mockResolvedValue(null);
  mockPlayer.mockResolvedValue(null);
});

function req(path: string, params: Record<string, string> = {}) {
  const url = new URL(`http://localhost${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString());
}

describe("GET /api/public/dwz-archive/tournaments", () => {
  test("429 when rate limited, without touching the database", async () => {
    mockRl.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 });
    const res = await listGET(req("/api/public/dwz-archive/tournaments"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(mockList).not.toHaveBeenCalled();
  });

  test("defaults to page 1 at the default page size", async () => {
    const res = await listGET(req("/api/public/dwz-archive/tournaments"));
    expect(res.status).toBe(200);
    expect(mockList.mock.calls[0][0]).toEqual({ page: 1, pageSize: 25 });
  });

  test("forwards the filters", async () => {
    await listGET(
      req("/api/public/dwz-archive/tournaments", {
        q: "Open",
        vkz: "C03",
        year: "2014",
        page: "2",
        pageSize: "10",
      }),
    );
    expect(mockList.mock.calls[0][0]).toEqual({
      q: "Open",
      vkz: "C03",
      year: 2014,
      page: 2,
      pageSize: 10,
    });
  });

  test("400 with Zod details on invalid params", async () => {
    const res = await listGET(
      req("/api/public/dwz-archive/tournaments", { page: "0" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockList).not.toHaveBeenCalled();
  });

  test("a page beyond the last is an empty page, not an error", async () => {
    const res = await listGET(
      req("/api/public/dwz-archive/tournaments", { page: "9999" }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).tournaments).toEqual([]);
  });

  test("500 is shaped, not leaked, when the query throws", async () => {
    mockList.mockRejectedValue(new Error("db down"));
    const res = await listGET(req("/api/public/dwz-archive/tournaments"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
  });
});

describe("GET /api/public/dwz-archive/tournaments/[id]", () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  test("404 for an unknown tournament", async () => {
    const res = await detailGET(
      req("/api/public/dwz-archive/tournaments/1"),
      params("1"),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "tournamentNotFound" });
  });

  test("games are excluded by default and included on ?games=1", async () => {
    mockDetail.mockResolvedValue({
      tournament: { legacyId: 1 },
      evaluations: [],
      games: null,
      gameCount: 12,
    } as never);

    await detailGET(req("/api/public/dwz-archive/tournaments/1"), params("1"));
    expect(mockDetail.mock.calls[0][1]).toEqual({ includeGames: false });

    await detailGET(
      req("/api/public/dwz-archive/tournaments/1", { games: "1" }),
      params("1"),
    );
    expect(mockDetail.mock.calls[1][1]).toEqual({ includeGames: true });
  });

  test("400 on an unrecognized games value", async () => {
    const res = await detailGET(
      req("/api/public/dwz-archive/tournaments/1", { games: "yes" }),
      params("1"),
    );
    expect(res.status).toBe(400);
    expect(mockDetail).not.toHaveBeenCalled();
  });

  test("429 short-circuits before the lookup", async () => {
    mockRl.mockResolvedValue({ allowed: false, retryAfterSeconds: 3 });
    const res = await detailGET(
      req("/api/public/dwz-archive/tournaments/1"),
      params("1"),
    );
    expect(res.status).toBe(429);
    expect(mockDetail).not.toHaveBeenCalled();
  });
});

describe("GET /api/public/dwz-archive/players/[pkz]", () => {
  const params = (pkz: string) => ({ params: Promise.resolve({ pkz }) });

  test("404 for an unknown pkz", async () => {
    const res = await playerGET(
      req("/api/public/dwz-archive/players/10-029-00123"),
      params("10-029-00123"),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "playerNotFound" });
  });

  test("returns the archive profile and url-decodes the pkz", async () => {
    mockPlayer.mockResolvedValue({
      person: { pkz: "10-029/123", displayName: "Weber, Klaus" },
      evaluations: [],
      memberships: [],
      gameCount: 0,
    } as never);
    const res = await playerGET(
      req("/api/public/dwz-archive/players/10-029%2F123"),
      params("10-029%2F123"),
    );
    expect(res.status).toBe(200);
    expect(mockPlayer).toHaveBeenCalledWith("10-029/123");
    expect((await res.json()).person.displayName).toBe("Weber, Klaus");
  });

  test("429 short-circuits before the lookup", async () => {
    mockRl.mockResolvedValue({ allowed: false, retryAfterSeconds: 7 });
    const res = await playerGET(
      req("/api/public/dwz-archive/players/1"),
      params("1"),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("7");
    expect(mockPlayer).not.toHaveBeenCalled();
  });
});
