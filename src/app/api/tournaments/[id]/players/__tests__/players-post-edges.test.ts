/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/players — edge behavior the sex-propagation
 * suite doesn't cover: rank assignment, the late-entry rating snapshot
 * (docs/plans/freeze-rating-at-tournament-start.md), validation shape, and
 * the (absent) duplicate-player dedupe.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
// The starting rank is read under the Tournament row (FINDING-11,
// src/lib/starting-rank.ts; the lock is pinned in its own test): here it
// answers the mocked maximum + 1.
vi.mock("@/lib/starting-rank", async () => {
  const { db } = await import("@/lib/db");
  return {
    nextStartingRank: vi.fn(async (tx: { player?: { aggregate?: unknown } }, tournamentId: string) => {
      const client = (tx?.player?.aggregate ? tx : db) as typeof db;
      const max = (await client.player.aggregate({ where: { tournamentId }, _max: { startingRank: true } } as never)) as
        | { _max?: { startingRank?: number | null } }
        | undefined;
      return (max?._max?.startingRank ?? 0) + 1;
    }),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    player: { aggregate: vi.fn(), create: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
// A started Swiss tournament without completed rounds: no missed rounds to
// record (players-post-late-entry.test.ts covers the late entry itself).
vi.mock("@/lib/late-entry/context", () => ({
  loadLateEntryContext: vi.fn(async () => ({
    system: "SWISS",
    situation: { kind: "byes", completedRounds: [], openRound: null },
    rounds: [],
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
  })),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockAggregate = vi.mocked(db.player.aggregate);
const mockCreate = vi.mocked(db.player.create);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

async function callPost(body: unknown) {
  const { POST } = await import("../route");
  return POST(jsonRequest(body), { params }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockAggregate.mockResolvedValue({ _max: { startingRank: 7 } } as never);
  mockRoundCount.mockResolvedValue(0 as never);
  mockCreate.mockImplementation(((args: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: "p-new", ...args.data })) as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({ player: { create: mockCreate } });
  });
});

const ALICE = { name: "Alice", ratingNational: 1900, ratingInternational: 2000 };

describe("starting rank assignment", () => {
  test("new player gets max(startingRank) + 1", async () => {
    const res = await callPost(ALICE);
    expect(res.status).toBe(201);
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({
      data: { startingRank: 8, tournamentId: "t1" },
    });
  });

  test("first player of an empty tournament gets rank 1 (aggregate null)", async () => {
    mockAggregate.mockResolvedValue({ _max: { startingRank: null } } as never);
    await callPost(ALICE);
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({ data: { startingRank: 1 } });
  });
});

describe("late-entry rating snapshot (freeze policy)", () => {
  test("pre-R1 (no non-PENDING rounds): atStart fields are NOT written", async () => {
    mockRoundCount.mockResolvedValue(0 as never);
    await callPost(ALICE);
    const data = (mockCreate.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("ratingNationalAtStart");
    expect(data).not.toHaveProperty("ratingInternationalAtStart");
  });

  test("late entry (R1 exists): atStart snapshots the live ratings at insert", async () => {
    mockRoundCount.mockResolvedValue(1 as never);
    await callPost(ALICE);
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({
      data: { ratingNationalAtStart: 1900, ratingInternationalAtStart: 2000 },
    });
  });

  test("the round filter excludes PENDING placeholder rounds", async () => {
    await callPost(ALICE);
    expect(mockRoundCount).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: { not: "PENDING" } },
    });
  });
});

describe("birthDate normalization", () => {
  test("year-only birthDate persists as January 1st UTC of that year", async () => {
    await callPost({ ...ALICE, birthDate: "1990" });
    const data = (mockCreate.mock.calls[0]![0] as { data: { birthDate: Date } }).data;
    expect(data.birthDate).toEqual(new Date("1990-01-01"));
  });

  test("empty birthDate persists as null", async () => {
    await callPost({ ...ALICE, birthDate: "" });
    const data = (mockCreate.mock.calls[0]![0] as { data: { birthDate: unknown } }).data;
    expect(data.birthDate).toBeNull();
  });

  test("garbage birthDate → 400 (never reaches Prisma — BUG-006 guard at the player schema)", async () => {
    const res = await callPost({ ...ALICE, birthDate: "banana" });
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe("validation shape", () => {
  test("missing name → 400 { error: validationFailed, details }", async () => {
    const res = await callPost({ ratingNational: 1500 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(res.body.details).toBeDefined();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("JSON null body → 400, not 500 (parse(null) is a ZodError)", async () => {
    const res = await callPost(null);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
  });
});

describe("duplicate players", () => {
  test("MARKED current-behavior pin: adding the same rating-list entry twice is ACCEPTED (no route-level dedupe)", async () => {
    // There is no unique constraint on (tournamentId, fideId) and the route
    // performs no duplicate check — adding the same person twice (e.g. two
    // clicks in the search modal) creates two Player rows. Dedupe is left to
    // the UI today. Documented, not endorsed: if a dedupe guard is ever
    // added, flip this pin to expect 409/400.
    const body = { ...ALICE, fideId: "700070" };
    const first = await callPost(body);
    const second = await callPost(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });
});

describe("audit", () => {
  test("writes PLAYER_ADDED with the created snapshot inside the transaction", async () => {
    await callPost({ ...ALICE, club: "SC Test" });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as Record<string, unknown>;
    expect(audit).toMatchObject({
      tournamentId: "t1",
      type: "PLAYER_ADDED",
      entity: { type: "player", id: "p-new" },
      after: {
        name: "Alice",
        startingRank: 8,
        ratingNational: 1900,
        ratingInternational: 2000,
        club: "SC Test",
      },
    });
  });
});
