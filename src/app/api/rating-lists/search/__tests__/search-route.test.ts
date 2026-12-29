import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";
import { OVERFETCH_FACTOR } from "@/lib/rating-lists/search-merge";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindMany = vi.mocked(db.ratingListEntry.findMany);

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

function req(params: Record<string, string>) {
  const url = new URL("http://localhost/api/rating-lists/search");
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return new Request(url.toString());
}

async function callGet(request: Request): Promise<Response> {
  const res = await GET(request);
  if (!res) throw new Error("GET returned undefined");
  return res;
}

/** Build a raw RatingListEntry-shape row for the findMany mock. */
function row(overrides: Record<string, unknown>) {
  return {
    id: "x",
    name: "Wolf,Peter",
    title: null,
    rating: 2000,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
    ...overrides,
  };
}

describe("GET /api/rating-lists/search", () => {
  test("requires authentication", async () => {
    mockRequireAuth.mockResolvedValue({
      error: new Response("Unauthorized", { status: 401 }) as never,
    });

    const res = await callGet(req({ q: "Weber" }));
    expect(res.status).toBe(401);
  });

  test("400 when neither q nor club provided", async () => {
    const res = await callGet(req({}));
    expect(res.status).toBe(400);
  });

  test("400 when both q and club are too short (< 2)", async () => {
    const res = await callGet(req({ q: "W", club: "A" }));
    expect(res.status).toBe(400);
  });

  test("accepts club-only search (no q)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    const res = await callGet(req({ club: "Altbach" }));
    expect(res.status).toBe(200);

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toMatchObject({
      club: { contains: "Altbach", mode: "insensitive" },
    });
    expect(call.where).not.toHaveProperty("OR");
  });

  test("accepts q-only search (backwards compatible)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    const res = await callGet(req({ q: "Weber" }));
    expect(res.status).toBe(200);

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toMatchObject({
      OR: [
        { name: { startsWith: "Weber", mode: "insensitive" } },
        { fideId: "Weber" },
        { nationalId: "Weber" },
      ],
    });
  });

  test("q + club combines both filters with AND", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", club: "Altbach" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toEqual(
      expect.objectContaining({
        club: { contains: "Altbach", mode: "insensitive" },
        OR: expect.arrayContaining([
          { name: { startsWith: "Wolf", mode: "insensitive" } },
        ]),
      }),
    );
  });

  test("q + type + club applies all three", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", club: "Altbach", type: "DWZ" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toEqual(
      expect.objectContaining({
        ratingList: expect.objectContaining({ type: "DWZ" }),
        club: { contains: "Altbach", mode: "insensitive" },
        OR: expect.any(Array),
      }),
    );
  });

  test("invalid type returns 400", async () => {
    const res = await callGet(req({ q: "Weber", type: "INVALID" }));
    expect(res.status).toBe(400);
  });

  test("excludes entries from in-progress rating lists (playerCount=0)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Weber" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toEqual(
      expect.objectContaining({
        ratingList: expect.objectContaining({ playerCount: { gt: 0 } }),
      }),
    );
  });

  test("playerCount filter is set even when type filter is also supplied", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Weber", type: "DWZ" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toEqual(
      expect.objectContaining({
        ratingList: expect.objectContaining({
          type: "DWZ",
          playerCount: { gt: 0 },
        }),
      }),
    );
  });

  test("wildcard query uses contains", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "*weber" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toMatchObject({
      OR: [
        { name: { contains: "weber", mode: "insensitive" } },
        { fideId: "weber" },
        { nationalId: "weber" },
      ],
    });
  });

  test("expands umlaut query — 'Köhlmann' also searches 'Koehlmann'", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Köhlmann" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    // Both spellings appear as separate name clauses so DSB Köhlmann + FIDE
    // Koehlmann rows are both fetched, then the merge collapses them.
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Köhlmann", mode: "insensitive" } },
        { name: { startsWith: "Koehlmann", mode: "insensitive" } },
        { fideId: "Köhlmann" }, // raw term used for ID columns (literal codes)
        { nationalId: "Köhlmann" },
      ]),
    );
  });

  test("expands ASCII query — 'Mueller' also searches 'Müller'", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Mueller" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Mueller", mode: "insensitive" } },
        { name: { startsWith: "Müller", mode: "insensitive" } },
      ]),
    );
  });

  test("expands ß query — 'Weiß' also searches 'Weiss'", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Weiß" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Weiß", mode: "insensitive" } },
        { name: { startsWith: "Weiss", mode: "insensitive" } },
      ]),
    );
  });

  test("expansion respects wildcard prefix — '*Müller' uses contains", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "*Müller" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { contains: "Müller", mode: "insensitive" } },
        { name: { contains: "Mueller", mode: "insensitive" } },
      ]),
    );
  });

  test("no expansion for plain ASCII without umlaut bigrams or comma", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Schmidt" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    // Three items: one name clause, fideId, nationalId — same as before
    // the expansion feature.
    expect(call.where.OR).toHaveLength(3);
  });

  test("expands DSB comma form — 'Tran,Minh' also searches 'Tran, Minh'", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Tran,Minh" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Tran,Minh", mode: "insensitive" } },
        { name: { startsWith: "Tran, Minh", mode: "insensitive" } },
      ]),
    );
  });

  test("expands FIDE comma form — 'Tran, Minh' also searches 'Tran,Minh'", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Tran, Minh" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Tran, Minh", mode: "insensitive" } },
        { name: { startsWith: "Tran,Minh", mode: "insensitive" } },
      ]),
    );
  });

  test("composes umlaut + comma expansions for 'Müller,Hans' (4 spellings)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Müller,Hans" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { OR: Array<Record<string, unknown>> };
    };
    expect(call.where.OR).toEqual(
      expect.arrayContaining([
        { name: { startsWith: "Müller,Hans", mode: "insensitive" } },
        { name: { startsWith: "Müller, Hans", mode: "insensitive" } },
        { name: { startsWith: "Mueller,Hans", mode: "insensitive" } },
        { name: { startsWith: "Mueller, Hans", mode: "insensitive" } },
      ]),
    );
  });

  test("response shape is { entries, hasMore } with merged entries", async () => {
    mockFindMany.mockResolvedValue([
      row({ id: "1", fideId: "12345", rating: 2200, ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" } }),
      row({ id: "2", fideId: "12345", rating: 2100, ratingList: { type: "FIDE_RAPID",    validityPeriod: "2026-01" } }),
      row({ id: "3", fideId: "12345", rating: 2050, ratingList: { type: "FIDE_BLITZ",    validityPeriod: "2026-01" } }),
    ] as never);

    const res = await callGet(req({ q: "Wolf" }));
    const body = await res.json();

    expect(body).toEqual({
      entries: expect.any(Array),
      hasMore: false,
    });
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]).toMatchObject({
      identityKey: "fide:12345",
      ratings: { FIDE_STANDARD: 2200, FIDE_RAPID: 2100, FIDE_BLITZ: 2050 },
    });
  });

  test("hasMore=true when merged result exceeds limit", async () => {
    mockFindMany.mockResolvedValue([
      row({ id: "1", fideId: "AAA", name: "Aaron"    }),
      row({ id: "2", fideId: "BBB", name: "Brigitte" }),
    ] as never);

    const res = await callGet(req({ q: "Aaron", limit: "1" }));
    const body = await res.json();

    expect(body.entries).toHaveLength(1);
    expect(body.hasMore).toBe(true);
  });

  test("over-fetches raw rows by OVERFETCH_FACTOR from the first row (offset counts merged rows, RISK-015)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", limit: "50", offset: "100" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 150 * OVERFETCH_FACTOR,
        skip: 0,
      }),
    );
  });

  test("limit defaults to 50 (raw take = 200)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 50 * OVERFETCH_FACTOR,
        skip: 0,
      }),
    );
  });

  test("limit is clamped to max 400 (raw take = 1600)", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", limit: "99999" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 400 * OVERFETCH_FACTOR }),
    );
  });

  test("limit is clamped to min 1", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", limit: "0" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 1 * OVERFETCH_FACTOR }),
    );
  });

  test("offset clamps to 0 for negative values", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf", offset: "-5" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0 }),
    );
  });

  test("orderBy name asc", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ q: "Wolf" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { name: "asc" } }),
    );
  });

  test("club is trimmed", async () => {
    mockFindMany.mockResolvedValue([] as never);

    await GET(req({ club: "  Altbach  " }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          club: { contains: "Altbach", mode: "insensitive" },
        }),
      }),
    );
  });
});

describe("GET /api/rating-lists/search — error contract", () => {
  test("DB failure → 500 internalServerError with an admin alert", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockFindMany.mockRejectedValueOnce(new Error("db down"));
    const res = await callGet(req({ q: "Wolf" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ route: "GET /api/rating-lists/search", status: 500 }),
      }),
    );
    spy.mockRestore();
  });
});
