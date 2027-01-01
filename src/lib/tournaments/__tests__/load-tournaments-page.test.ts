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

import {
  loadTournamentsPage,
  TOURNAMENTS_PAGE_SIZE,
  TOURNAMENTS_PAGE_SIZE_MAX,
} from "../load-tournaments-page";

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
});

describe("loadTournamentsPage — pagination", () => {
  it("applies a take cap so admin cannot accidentally pull tens of thousands of rows", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.take).toBeDefined();
    expect(args.take).toBeLessThanOrEqual(TOURNAMENTS_PAGE_SIZE_MAX);
    expect(args.take).toBe(TOURNAMENTS_PAGE_SIZE);
  });

  it("computes skip from page=3 and PAGE_SIZE", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 3 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(2 * TOURNAMENTS_PAGE_SIZE);
    expect(args.take).toBe(TOURNAMENTS_PAGE_SIZE);
  });

  it("clamps page < 1 to page 1 (skip=0)", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 0 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(0);
  });

  it("returns total from count() so the caller can render pagination chrome", async () => {
    mockCount.mockResolvedValue(123);
    const result = await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1 });
    expect(result.total).toBe(123);
  });

  it("ADMIN sees all tournaments in the 'all' scope (where: {})", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, scope: "all" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual(MAIN);
  });

  it("ARBITER sees own + collaborator tournaments", async () => {
    await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual({
      ...MAIN,
      OR: [
        { createdById: "u1" },
        { collaborators: { some: { userId: "u1" } } },
      ],
    });
  });

  it("SUPER_ADMIN sees all tournaments in the \"all\" scope", async () => {
    await loadTournamentsPage({ role: "SUPER_ADMIN", userId: "u1", page: 1, scope: "all" });
    expect(mockFindMany.mock.calls[0]![0]!.where).toEqual(MAIN);
  });

});

/** A further stage is no tournament of its own (src/lib/main-tournament). */
const MAIN = { followUpOf: { is: null } };

const MINE_WHERE = {
  ...MAIN,
  OR: [
    { createdById: "u1" },
    { collaborators: { some: { userId: "u1" } } },
  ],
};

const PLAYING_WHERE = {
  ...MAIN,
  isTestCopy: false,
  visibility: { not: "DRAFT" },
  players: { some: { userId: "u1" } },
};

describe("loadTournamentsPage — scope", () => {
  it("an account that only plays starts with the tournaments it plays in", async () => {
    mockCount.mockImplementation((args: { where: object }) => Promise.resolve("players" in args.where ? 2 : 0));
    const result = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1 });
    expect(mockFindMany.mock.calls[0]![0]!.where).toEqual(PLAYING_WHERE);
    expect(result).toMatchObject({ scope: "playing", playingCount: 2, mineCount: 0, total: 2 });
  });

  it("one account leads one tournament and plays in another: both counted, each in its scope", async () => {
    mockCount.mockResolvedValue(1);
    const leads = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1, scope: "mine" });
    const plays = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1, scope: "playing" });
    expect(leads).toMatchObject({ scope: "mine", mineCount: 1, playingCount: 1 });
    expect(plays).toMatchObject({ scope: "playing", mineCount: 1, playingCount: 1 });
    expect(mockFindMany.mock.calls.map((c) => c[0].where)).toEqual([MINE_WHERE, PLAYING_WHERE]);
  });

  it("ARBITER without scope defaults to mine", async () => {
    const result = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual(MINE_WHERE);
    expect(result.scope).toBe("mine");
  });

  it('an ordinary account with scope "all" is forced back to mine (no privilege escalation via query param)', async () => {
    const result = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1, scope: "all" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual(MINE_WHERE);
    expect(result.scope).toBe("mine");
  });

  it("ADMIN without scope starts with its own tournaments", async () => {
    const result = await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual(MINE_WHERE);
    expect(result.scope).toBe("mine");
  });

  it('ADMIN can narrow to scope "mine"', async () => {
    const result = await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, scope: "mine" });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual(MINE_WHERE);
    expect(result.scope).toBe("mine");
  });

  it("returns mineCount and allCount for the admin tier (tab labels)", async () => {
    mockCount.mockImplementation((args: { where?: object }) =>
      Promise.resolve(args && Object.keys(args.where ?? {}).length === 1 ? 42 : 7),
    );
    const result = await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, scope: "all" });
    expect(result.allCount).toBe(42);
    expect(result.mineCount).toBe(7);
    expect(result.total).toBe(42);
  });

  it("total matches the active scope for ARBITER on mine", async () => {
    mockCount.mockImplementation((args: { where?: object }) =>
      Promise.resolve(args && Object.keys(args.where ?? {}).length === 1 ? 42 : 7),
    );
    const result = await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1, scope: "mine" });
    expect(result.total).toBe(7);
  });
});

describe("loadTournamentsPage — pageSize + name search (GET /api/tournaments)", () => {
  it("honours an explicit pageSize for take/skip", async () => {
    const result = await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 2, pageSize: 10 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.take).toBe(10);
    expect(args.skip).toBe(10);
    expect(result.pageSize).toBe(10);
  });

  it("clamps pageSize to TOURNAMENTS_PAGE_SIZE_MAX and to at least 1", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, pageSize: 10_000 });
    expect(mockFindMany.mock.calls[0]![0]!.take).toBe(TOURNAMENTS_PAGE_SIZE_MAX);
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, pageSize: 0 });
    expect(mockFindMany.mock.calls[1]![0]!.take).toBe(1);
  });

  it("adds a case-insensitive name filter on the all scope", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, scope: "all", q: "  Open " });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual({ AND: [MAIN, { name: { contains: "Open", mode: "insensitive" } }] });
  });

  it("ANDs the name filter with the mine scope and applies it to the counts", async () => {
    await loadTournamentsPage({ role: "ARBITER", userId: "u1", page: 1, q: "Open" });
    const nameWhere = { name: { contains: "Open", mode: "insensitive" } };
    expect(mockFindMany.mock.calls[0]![0]!.where).toEqual({ AND: [MINE_WHERE, nameWhere] });
    const countWheres = mockCount.mock.calls.map((c) => (c[0] as { where: unknown }).where);
    expect(countWheres).toContainEqual({ AND: [MINE_WHERE, nameWhere] });
    expect(countWheres).toContainEqual({ AND: [PLAYING_WHERE, nameWhere] });
  });

  it("ignores a blank q", async () => {
    await loadTournamentsPage({ role: "ADMIN", userId: "u1", page: 1, scope: "all", q: "   " });
    expect(mockFindMany.mock.calls[0]![0]!.where).toEqual(MAIN);
  });
});
