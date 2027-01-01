/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/tournaments (collection list, MCP `list_tournaments`).
 * Runs the REAL auth-helpers and the REAL shared loader
 * (src/lib/tournaments/load-tournaments-page.ts); only @/lib/auth and
 * @/lib/db are mocked.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    user: { findUnique: vi.fn() },
    tournament: { findMany: vi.fn(), count: vi.fn() },
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockFindMany = vi.mocked(db.tournament.findMany);
const mockCount = vi.mocked(db.tournament.count);

type MockResponse = { status: number; body: Record<string, unknown> };

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({ user: { id, role, email: "c@x", name: "C" } } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

async function callGet(query = ""): Promise<MockResponse> {
  const { GET } = await import("../route");
  const req = { url: `http://localhost/api/tournaments${query}` } as unknown as Request;
  return (await GET(req)) as unknown as MockResponse;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Open 2026",
    publicSlug: "open-2026",
    type: "SWISS",
    status: "SETUP",
    dateFrom: new Date("2026-05-01T00:00:00Z"),
    dateTo: new Date("2026-05-03T00:00:00Z"),
    rounds: 7,
    createdById: "caller-id",
    createdBy: { name: "C" },
    collaborators: [],
    _count: { players: 12 },
    isTestCopy: false,
    testCopyOfId: null,
    // fields the route must NOT leak into the compact row
    descriptionDe: "long text",
    ...overrides,
  };
}

/** A further stage is no tournament of its own (src/lib/main-tournament). */
const MAIN = { followUpOf: { is: null } };

const MINE_WHERE = {
  ...MAIN,
  OR: [
    { createdById: "caller-id" },
    { collaborators: { some: { userId: "caller-id" } } },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
  mockCount.mockResolvedValue(0);
});

describe("GET /api/tournaments — auth", () => {
  test("401 when not signed in", async () => {
    mockAuth.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test.each(["UNKNOWN"])("403 for %s", async (role) => {
    loginAs(role);
    const res = await callGet();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("forbidden");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("200 for %s", async (role) => {
    loginAs(role);
    const res = await callGet();
    expect(res.status).toBe(200);
  });
});

describe("GET /api/tournaments — query validation", () => {
  test.each([
    ["?scope=everything"],
    ["?page=0"],
    ["?page=abc"],
    ["?pageSize=61"],
    ["?pageSize=0"],
  ])("400 with details for %s", async (query) => {
    loginAs("ARBITER");
    const res = await callGet(query);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/tournaments — scope + paging", () => {
  test("defaults to scope=mine, page 1, pageSize 24 — even for ADMIN", async () => {
    loginAs("ADMIN");
    const res = await callGet();
    const args = mockFindMany.mock.calls[0]![0] as { where: unknown; take: number; skip: number };
    expect(args.where).toEqual(MINE_WHERE);
    expect(args.take).toBe(24);
    expect(args.skip).toBe(0);
    expect(res.body).toMatchObject({ page: 1, pageSize: 24, total: 0, scope: "mine" });
  });

  test("scope=all lists every tournament for an admin", async () => {
    loginAs("ADMIN");
    mockCount.mockImplementation(((args: { where?: object }) =>
      Promise.resolve(Object.keys(args?.where ?? {}).length === 1 ? 42 : 3)) as never);
    const res = await callGet("?scope=all");
    expect((mockFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual(MAIN);
    expect(res.body.total).toBe(42);
    expect(res.body.scope).toBe("all");
  });

  test("scope=all stays the own tournaments for everybody else", async () => {
    loginAs("ARBITER");
    const res = await callGet("?scope=all");
    expect((mockFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual(MINE_WHERE);
    expect(res.body.scope).toBe("mine");
  });

  test("forwards page, pageSize and q to the loader", async () => {
    loginAs("ARBITER");
    await callGet("?page=3&pageSize=10&q=Open");
    const args = mockFindMany.mock.calls[0]![0] as { where: unknown; take: number; skip: number };
    expect(args.take).toBe(10);
    expect(args.skip).toBe(20);
    expect(args.where).toEqual({
      AND: [MINE_WHERE, { name: { contains: "Open", mode: "insensitive" } }],
    });
  });
});

describe("GET /api/tournaments — row shape", () => {
  test("returns compact rows with access flags", async () => {
    loginAs("ARBITER");
    mockFindMany.mockResolvedValue([
      row(),
      row({ id: "t2", createdById: "other", collaborators: [{ permission: "OPERATIONS" }] }),
    ] as never);
    const res = await callGet("?scope=all");
    const tournaments = res.body.tournaments as Array<Record<string, unknown>>;
    expect(tournaments).toHaveLength(2);
    expect(tournaments[0]).toEqual({
      id: "t1",
      name: "Open 2026",
      publicSlug: "open-2026",
      type: "SWISS",
      status: "SETUP",
      startDate: new Date("2026-05-01T00:00:00Z"),
      endDate: new Date("2026-05-03T00:00:00Z"),
      totalRounds: 7,
      playerCount: 12,
      createdById: "caller-id",
      createdByName: "C",
      isTestCopy: false,
      testCopyOfId: null,
      access: "OWNER",
    });
    expect(tournaments[1]!.access).toBe("OPERATIONS");
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: the arbiter's own list keeps
  // test copies (marked), so the UI and MCP list_tournaments can tell them.
  test("a test copy is listed with its flag and its original", async () => {
    loginAs("ARBITER");
    mockFindMany.mockResolvedValue([row({ id: "t9", isTestCopy: true, testCopyOfId: "t1" })] as never);
    const res = await callGet();
    const tournaments = res.body.tournaments as Array<Record<string, unknown>>;
    expect(tournaments[0]).toMatchObject({ id: "t9", isTestCopy: true, testCopyOfId: "t1" });
  });

  test("admin tier gets OWNER on foreign tournaments", async () => {
    loginAs("ADMIN");
    mockFindMany.mockResolvedValue([row({ createdById: "other" })] as never);
    const res = await callGet("?scope=all");
    const tournaments = res.body.tournaments as Array<Record<string, unknown>>;
    expect(tournaments[0]!.access).toBe("OWNER");
  });

  test("500 with the generic i18n error when the loader throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    loginAs("ARBITER");
    mockFindMany.mockRejectedValueOnce(new Error("db down"));
    const res = await callGet();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
