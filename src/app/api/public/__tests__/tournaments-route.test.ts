import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindMany = vi.fn();
const mockCount = vi.fn();
const mockGroupBy = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
    },
  },
}));

import { wholeStatusWhere } from "@/lib/main-tournament/where";
import { GET } from "../tournaments/route";

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
  // groupBy is called twice (byType, byStatus) per request
  mockGroupBy.mockResolvedValue([]);
});

function url(qs: string): Request {
  return new Request(`http://localhost/api/public/tournaments?${qs}`);
}

describe("GET /api/public/tournaments — query parsing", () => {
  it("clamps pageSize to MAX (60)", async () => {
    await GET(url("pageSize=999"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.take).toBeLessThanOrEqual(60);
  });

  it("clamps pageSize to min 1", async () => {
    await GET(url("pageSize=0"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.take).toBeGreaterThanOrEqual(1);
  });

  it("defaults to date_desc sort when sort param is missing", async () => {
    await GET(url(""));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toMatchObject({ dateFrom: { sort: "desc" } });
  });

  it("parses search q into a case-insensitive contains across name/location/organizer", async () => {
    await GET(url("q=berlin"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.OR).toBeDefined();
    expect(args.where.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: { contains: "berlin", mode: "insensitive" } }),
      ]),
    );
  });

  it("parses comma-separated type filter", async () => {
    await GET(url("type=SWISS,KNOCKOUT"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.type).toEqual({ in: ["SWISS", "KNOCKOUT"] });
  });

  it("ignores unknown type values", async () => {
    await GET(url("type=FAKE,SWISS"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.type).toEqual({ in: ["SWISS"] });
  });

  it("parses comma-separated status filter", async () => {
    await GET(url("status=SETUP,COMPLETED"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.AND).toEqual(wholeStatusWhere(["SETUP", "COMPLETED"]));
  });

  it("parses dateFrom / dateTo filters", async () => {
    await GET(url("dateFrom=2026-01-01&dateTo=2026-12-31"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.dateFrom.gte).toBeInstanceOf(Date);
    expect(args.where.dateFrom.lte).toBeInstanceOf(Date);
  });

  it("paginates: page=3, pageSize=10 → skip=20, take=10", async () => {
    await GET(url("page=3&pageSize=10"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(20);
    expect(args.take).toBe(10);
  });

  it("ignores unparseable dateFrom/dateTo instead of filtering or crashing", async () => {
    const res = await GET(url("dateFrom=garbage&dateTo=also-garbage"));
    expect(res.status).toBe(200);
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where.dateFrom).toBeUndefined();
  });

  it("falls back to the default sort for an unknown sort value", async () => {
    await GET(url("sort=bogus"));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.orderBy).toMatchObject({ dateFrom: { sort: "desc" } });
  });
});

describe("GET /api/public/tournaments — facets", () => {
  it("computes byType facet by removing the type filter from the count query", async () => {
    await GET(url("type=SWISS&status=COMPLETED"));
    // Find the groupBy("type") call and confirm its where.type is undefined.
    const typeCall = mockGroupBy.mock.calls.find((c) => c[0]?.by?.[0] === "type");
    expect(typeCall).toBeDefined();
    expect(typeCall![0]!.where!.type).toBeUndefined();
    // Status filter must still apply so the chip count is consistent with the
    // user's other selections.
    expect(typeCall![0]!.where!.AND).toEqual(wholeStatusWhere(["COMPLETED"]));
  });

  it("computes byStatus facet by removing the status filter", async () => {
    await GET(url("type=SWISS&status=COMPLETED"));
    // The total first, then one count per state of the whole tournament.
    const [base] = (mockCount.mock.calls[1]![0] as { where: { AND: Record<string, unknown>[] } }).where.AND;
    expect(base.AND).toBeUndefined();
    expect(base.type).toEqual({ in: ["SWISS"] });
  });
});

describe("GET /api/public/tournaments — response shape", () => {
  it("serializes Date fields as ISO strings", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        name: "Spring",
        type: "SWISS",
        status: "COMPLETED",
        location: "Berlin",
        latitude: 52.52,
        longitude: 13.4,
        dateFrom: new Date("2026-05-01T00:00:00Z"),
        dateTo: new Date("2026-05-03T00:00:00Z"),
        rounds: 7,
        publicSlug: "spring",
        registrationOpen: false,
        registrationDeadline: null,
        timeControlType: "STANDARD",
        federation: "GER",
        organizer: "BCC",
        heroImageUrl: null,
        _count: { players: 24 },
      },
    ]);
    mockCount.mockResolvedValue(1);
    const res = await GET(url(""));
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].playerCount).toBe(24);
    // dateFrom is serialised by JSON.stringify on Date → ISO string
    expect(typeof body.items[0].dateFrom).toBe("string");
  });

  it("projects items onto the public shape — never-public fields don't pass through", async () => {
    // BUG-009/BUG-013-class pin: even if the select were widened (or Prisma
    // handed back extra columns), the explicit mapping must keep the
    // tournament's contact email, registration token and internal keys out
    // of the public directory payload.
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        name: "Spring",
        type: "SWISS",
        status: "COMPLETED",
        location: "Berlin",
        latitude: null,
        longitude: null,
        dateFrom: null,
        dateTo: null,
        rounds: 7,
        publicSlug: "spring",
        registrationOpen: true,
        registrationDeadline: null,
        timeControlType: "STANDARD",
        federation: null,
        organizer: null,
        heroImageUrl: null,
        _count: { players: 8 },
        event: null,
        // never-public extras:
        email: "contact-private@example.com",
        registrationToken: "invite-secret-token",
        databaseKey: "internal-key",
        createdById: "user-1",
      },
    ]);
    mockCount.mockResolvedValue(1);
    const res = await GET(url(""));
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("contact-private@example.com");
    expect(text).not.toContain("registrationToken");
    expect(text).not.toContain("invite-secret-token");
    expect(text).not.toContain("databaseKey");
    expect(text).not.toContain("createdById");
  });

  it("requests only public columns from the DB (no email/registrationToken/databaseKey)", async () => {
    await GET(url(""));
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.select.email).toBeUndefined();
    expect(args.select.registrationToken).toBeUndefined();
    expect(args.select.databaseKey).toBeUndefined();
    expect(args.select.createdById).toBeUndefined();
  });
});
