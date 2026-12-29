/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/teams/sort — the optional `sortingDisplay`
 * ("sort by" in the pre-R1 sort dialog): sorts by that criterion and persists
 * it on the tournament in the same transaction, pre-R1 only.
 * See docs/plans/pre-r1-sort-transparency.md.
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
  // Mirrors the real guard: OPERATIONS collaborators may not touch config.
  requireConfigPermission: vi.fn(async (permission: string) =>
    permission === "OPERATIONS"
      ? { body: { error: "requiresFullAccess" }, status: 403 }
      : null,
  ),
}));
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findFirst: vi.fn() },
    team: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockRoundFindFirst = vi.mocked(db.round.findFirst);
const mockTeamFindMany = vi.mocked(db.team.findMany);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);
const txTeamUpdate = vi.fn();
const txTournamentUpdate = vi.fn();
/** The team lock (first statement) answers these ids. */
let lockedTeams = ["tNat", "tInt"];
const txQueryRaw = vi.fn(async () => lockedTeams.map((id) => ({ id })));
/** The pre-R1 re-check under the team lock. */
const txRoundFindFirst = vi.fn(async (): Promise<unknown> => null);

// "Nat" has the higher national average, "Int" the higher Elo average.
const TEAMS = [
  {
    id: "tNat",
    name: "Nat",
    members: [{ player: { ratingNational: 2200, ratingInternational: 1500 } }],
  },
  {
    id: "tInt",
    name: "Int",
    members: [{ player: { ratingNational: 1800, ratingInternational: 2400 } }],
  },
];

function req(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

async function callSort(body: unknown) {
  const { POST } = await import("../sort/route");
  return POST(req(body), { params: Promise.resolve({ id: "t1" }) }) as unknown as Promise<{
    body: Record<string, unknown>;
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockTournamentFindUnique.mockResolvedValue({
    id: "t1",
    type: "SWISS_TEAM",
    sortingDisplay: "NATIONAL_RATING",
  } as never);
  mockRoundFindFirst.mockResolvedValue(null as never);
  mockTeamFindMany.mockResolvedValue(TEAMS as never);
  lockedTeams = ["tNat", "tInt"];
  txRoundFindFirst.mockResolvedValue(null);
  mockTransaction.mockImplementation(async (cb: unknown) =>
    (cb as (tx: unknown) => unknown)({
      $queryRaw: txQueryRaw,
      round: { findFirst: txRoundFindFirst },
      team: { update: txTeamUpdate },
      tournament: { update: txTournamentUpdate },
    }),
  );
});

describe("POST /teams/sort — sortingDisplay override", () => {
  test("without a criterion: sorts by the tournament's sortingDisplay, persists nothing", async () => {
    const res = await callSort({ mode: "rating_avg" });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenNthCalledWith(1, { where: { id: "tNat" }, data: { startingRank: 1 } });
    expect(txTournamentUpdate).not.toHaveBeenCalled();
    expect(mockRoundFindFirst).not.toHaveBeenCalled();
  });

  test("pre-R1: sorts by the chosen criterion and persists it in the same transaction", async () => {
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenNthCalledWith(1, { where: { id: "tInt" }, data: { startingRank: 1 } });
    expect(txTeamUpdate).toHaveBeenNthCalledWith(2, { where: { id: "tNat" }, data: { startingRank: 2 } });
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { sortingDisplay: "INTERNATIONAL_RATING" },
    });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({
      type: "TOURNAMENT_SETTINGS_UPDATED",
      after: { sortingDisplay: "INTERNATIONAL_RATING" },
    });
  });

  test("after round 1 → 409 SORT_CRITERION_PRE_R1_ONLY, nothing written", async () => {
    mockRoundFindFirst.mockResolvedValue({ id: "r1" } as never);
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      code: "SORT_CRITERION_PRE_R1_ONLY",
      error: "sortCriterionChangeBeforeRoundOneOnly",
    });
    expect(txTeamUpdate).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  // R1: changing the criterion changes a tournament setting → config permission.
  test("OPERATIONS collaborator changing the criterion → 403, nothing written", async () => {
    mockAuth.mockResolvedValue({ permission: "OPERATIONS", session: { user: { id: "u2" } } } as never);
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "requiresFullAccess" });
    expect(txTournamentUpdate).not.toHaveBeenCalled();
    expect(txTeamUpdate).not.toHaveBeenCalled();
  });

  test("FULL collaborator changing the criterion → 200 and persisted", async () => {
    mockAuth.mockResolvedValue({ permission: "FULL", session: { user: { id: "u3" } } } as never);
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(200);
    expect(txTournamentUpdate).toHaveBeenCalled();
  });

  test("OPERATIONS collaborator sorting with the current criterion (or none) → 200", async () => {
    mockAuth.mockResolvedValue({ permission: "OPERATIONS", session: { user: { id: "u2" } } } as never);
    expect((await callSort({ mode: "rating_avg" })).status).toBe(200);
    expect((await callSort({ mode: "rating_avg", sortingDisplay: "NATIONAL_RATING" })).status).toBe(200);
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("a criterion with a non-rating mode → 400", async () => {
    const res = await callSort({ mode: "alphabetical", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(400);
    expect(txTeamUpdate).not.toHaveBeenCalled();
  });

  test("an unknown criterion → 400 validation error", async () => {
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "NOPE" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
  });

  // R9: same { error, details } shape as players/resort (the Zod issues
  // array, docs/plans/api-route-helpers-sweep-guide.md), not the raw ZodError.
  test("Zod failure → { error, details: issues[] }", async () => {
    const res = await callSort({ mode: "sideways" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ["mode"] })]),
    );
  });

  // RESORT_SCHEDULE_BOUND (docs/plans/arbiter-flexibility.md, Phase 4): a
  // team round robin / team bracket was drawn from the starting ranks.
  test.each(["RR_TEAM", "KNOCKOUT_TEAM"])(
    "%s once a round was paired → 409 RESORT_SCHEDULE_BOUND, nothing written",
    async (type) => {
      mockTournamentFindUnique.mockResolvedValue({ id: "t1", type, sortingDisplay: "NATIONAL_RATING" } as never);
      mockRoundFindFirst.mockResolvedValue({ id: "r1" } as never);
      const res = await callSort({ mode: "alphabetical" });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
        error: "regenerateStartingRankBlockedScheduleBound",
        block: {
          code: "RESORT_SCHEDULE_BOUND",
          overridable: false,
          workarounds: [{ id: "openPairings" }, { id: "copyTournament" }],
        },
      });
      expect(mockRoundFindFirst).toHaveBeenCalledWith({
        where: { tournamentId: "t1", status: { not: "PENDING" } },
        select: { id: true },
      });
      expect(txTeamUpdate).not.toHaveBeenCalled();
    },
  );

  test.each(["RR_TEAM", "KNOCKOUT_TEAM"])("%s before round 1 → sorted (200)", async (type) => {
    mockTournamentFindUnique.mockResolvedValue({ id: "t1", type, sortingDisplay: "NATIONAL_RATING" } as never);
    const res = await callSort({ mode: "alphabetical" });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenCalled();
  });

  test("SWISS_TEAM after round 1 → still sorted (not schedule-bound)", async () => {
    mockRoundFindFirst.mockResolvedValue({ id: "r1" } as never);
    const res = await callSort({ mode: "alphabetical" });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenCalled();
  });

  test("after round 1, sortingDisplay equal to the current value is a no-op, not 409", async () => {
    mockRoundFindFirst.mockResolvedValue({ id: "r1" } as never);
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "NATIONAL_RATING" });
    expect(res.status).toBe(200);
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });
});

// L2 / D4: the team sort wrote the Tournament row (sortingDisplay) first and
// then the teams one by one, while a restore or tournament deletion locks
// every team in one statement and then the Tournament row: a lock cycle.
// The sort now locks every team in one statement first, repeats the pre-R1
// check under it, writes the teams, and the Tournament row last.
describe("POST /teams/sort — lock order", () => {
  test("teams locked in one statement → re-check → team writes → Tournament row last", async () => {
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res.status).toBe(200);
    const sql = (txQueryRaw.mock.calls[0] as unknown as [TemplateStringsArray])[0].join("?");
    expect(sql).toBe('SELECT "id" FROM "Team" WHERE "tournamentId" = ? FOR NO KEY UPDATE');
    const lock = txQueryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(txRoundFindFirst.mock.invocationCallOrder[0]);
    expect(txRoundFindFirst.mock.invocationCallOrder[0]).toBeLessThan(txTeamUpdate.mock.invocationCallOrder[0]);
    expect(Math.max(...txTeamUpdate.mock.invocationCallOrder)).toBeLessThan(txTournamentUpdate.mock.invocationCallOrder[0]);
  });

  test("round 1 generated while the sort waited → 409 SORT_CRITERION_PRE_R1_ONLY, nothing written", async () => {
    txRoundFindFirst.mockResolvedValue({ id: "r1" });
    const res = await callSort({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" });
    expect(res).toEqual({
      status: 409,
      body: { code: "SORT_CRITERION_PRE_R1_ONLY", error: "sortCriterionChangeBeforeRoundOneOnly" },
    });
    expect(txTeamUpdate).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("a team deleted since the read is skipped (no P2025 500)", async () => {
    lockedTeams = ["tNat"];
    const res = await callSort({ mode: "rating_avg" });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenCalledTimes(1);
    expect(txTeamUpdate).toHaveBeenCalledWith({ where: { id: "tNat" }, data: { startingRank: 1 } });
  });
});
