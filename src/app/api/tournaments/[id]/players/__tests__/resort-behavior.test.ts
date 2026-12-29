/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/players/resort — behavioral companion to the
 * static source-grep suite (resort-guard.test.ts), which only verifies the
 * guards are *mentioned*. Runs the handler with the REAL resort-policy and
 * player-sorting libs:
 *
 *   - pre-R1: frictionless (body never read), ranks re-derived by sort key
 *   - mid-tournament: schedule-bound types → 409 with machine-readable code,
 *     Swiss types → confirmSlug gate (missing/wrong → 400), correct slug →
 *     resort + STARTING_RANK_REGENERATED audit of only the CHANGED ranks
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
    round: { count: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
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

const mockTxTournamentUpdate = vi.fn();

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockRoundCount = vi.mocked(db.round.count);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockPlayerUpdate = vi.mocked(db.player.update);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1" });

// Ratings deliberately out of rank order: Bob (1800, rank 1) should end up
// BELOW Alice (2000, rank 2) after a NATIONAL_RATING resort.
const PLAYERS = [
  { id: "pA", name: "Alice", startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
  { id: "pB", name: "Bob", startingRank: 1, ratingNational: 1800, ratingInternational: 0 },
];

function tournament(type: string) {
  return { id: "t1", type, publicSlug: "my-slug", sortingDisplay: "NATIONAL_RATING" };
}

function bodyRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

/** Pre-R1 the handler must never read the body — reject if it does. */
function noBodyRequest(): Request {
  return {
    json: () => Promise.reject(new Error("body must not be read pre-R1")),
  } as unknown as Request;
}

async function callResort(request: Request) {
  const { POST } = await import("../resort/route");
  return POST(request, { params }) as unknown as Promise<{ body: Record<string, unknown>; status: number }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockTournamentFindUnique.mockResolvedValue(tournament("SWISS") as never);
  mockRoundCount.mockResolvedValue(0 as never);
  mockPlayerFindMany.mockResolvedValue(PLAYERS as never);
  mockPlayerUpdate.mockResolvedValue({} as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The players lock (first statement) and the "started meanwhile"
      // re-count: answers what the pre-read answered (players-lock-order.test.ts
      // pins the order and the refusals).
      // The players lock answers the roster the pre-read returned.
      $queryRaw: vi.fn(async () =>
        ((await mockPlayerFindMany.mock.results.at(-1)?.value) as { id: string }[]).map((p) => ({ id: p.id })),
      ),
      round: { count: mockRoundCount },
      player: { update: mockPlayerUpdate, findMany: mockPlayerFindMany },
      tournament: { update: mockTxTournamentUpdate },
    });
  });
});

describe("sortingDisplay override (pre-R1 sort dialog: 'sort by')", () => {
  // Alice has the higher national rating, Bob the higher Elo.
  const MIXED = [
    { id: "pA", name: "Alice", title: null, startingRank: 1, ratingNational: 2000, ratingInternational: 1500 },
    { id: "pB", name: "Bob", title: null, startingRank: 2, ratingNational: 1800, ratingInternational: 2300 },
  ];

  test("pre-R1: sorts by the chosen criterion and persists it on the tournament in the same transaction", async () => {
    mockPlayerFindMany.mockResolvedValue(MIXED as never);
    const res = await callResort(bodyRequest({ sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(200);
    // Bob (Elo 2300) now seeds first.
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pB" }, data: { startingRank: 1 } });
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pA" }, data: { startingRank: 2 } });
    expect(mockTxTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { sortingDisplay: "INTERNATIONAL_RATING" },
    });
    // Recorded as a settings change, inside the same transaction (tx passed).
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [auditArgs, tx] = vi.mocked(logAudit).mock.calls[0]!;
    expect(auditArgs).toMatchObject({
      type: "TOURNAMENT_SETTINGS_UPDATED",
      before: { sortingDisplay: "NATIONAL_RATING" },
      after: { sortingDisplay: "INTERNATIONAL_RATING" },
    });
    expect(tx).toBeDefined();
  });

  test("pre-R1: the same criterion as the tournament's writes no settings change", async () => {
    mockPlayerFindMany.mockResolvedValue(MIXED as never);
    const res = await callResort(bodyRequest({ sortingDisplay: "NATIONAL_RATING" }));
    expect(res.status).toBe(200);
    expect(mockTxTournamentUpdate).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("after round 1 → 409 SORT_CRITERION_PRE_R1_ONLY, nothing written", async () => {
    mockRoundCount.mockResolvedValue(1 as never);
    const res = await callResort(
      bodyRequest({ sortingDisplay: "INTERNATIONAL_RATING", confirmSlug: "my-slug" }),
    );
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      code: "SORT_CRITERION_PRE_R1_ONLY",
      error: "sortCriterionChangeBeforeRoundOneOnly",
    });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
    expect(mockTxTournamentUpdate).not.toHaveBeenCalled();
  });

  // R9: the current criterion is not a change — after round 1 it is a plain
  // (slug-confirmed) re-rank, not a 409.
  test("after round 1, sortingDisplay equal to the current value is a no-op, not 409", async () => {
    mockRoundCount.mockResolvedValue(1 as never);
    const res = await callResort(
      bodyRequest({ sortingDisplay: "NATIONAL_RATING", confirmSlug: "my-slug" }),
    );
    expect(res.status).toBe(200);
    expect(mockTxTournamentUpdate).not.toHaveBeenCalled();
  });

  test("an unknown criterion is a 400 validation error", async () => {
    const res = await callResort(bodyRequest({ sortingDisplay: "ELO_PLEASE" }));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("a criterion together with mode RANDOM is a 400 validation error", async () => {
    const res = await callResort(
      bodyRequest({ mode: "RANDOM", sortingDisplay: "INTERNATIONAL_RATING" }),
    );
    expect(res.status).toBe(400);
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  // R1: changing the criterion changes a tournament setting → same config
  // permission as the settings PUT (OPERATIONS collaborators are refused).
  test("OPERATIONS collaborator changing the criterion → 403, setting and ranks unchanged", async () => {
    mockAuth.mockResolvedValue({ permission: "OPERATIONS", session: { user: { id: "u2" } } } as never);
    mockPlayerFindMany.mockResolvedValue(MIXED as never);
    const res = await callResort(bodyRequest({ sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "requiresFullAccess" });
    expect(mockTxTournamentUpdate).not.toHaveBeenCalled();
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("FULL collaborator changing the criterion → 200 and persisted", async () => {
    mockAuth.mockResolvedValue({ permission: "FULL", session: { user: { id: "u3" } } } as never);
    mockPlayerFindMany.mockResolvedValue(MIXED as never);
    const res = await callResort(bodyRequest({ sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(200);
    expect(mockTxTournamentUpdate).toHaveBeenCalled();
  });

  test("OPERATIONS collaborator re-sorting with the current criterion (or none) → 200", async () => {
    mockAuth.mockResolvedValue({ permission: "OPERATIONS", session: { user: { id: "u2" } } } as never);
    mockPlayerFindMany.mockResolvedValue(MIXED as never);
    expect((await callResort(noBodyRequest())).status).toBe(200);
    expect((await callResort(bodyRequest({ sortingDisplay: "NATIONAL_RATING" }))).status).toBe(200);
    expect(mockTxTournamentUpdate).not.toHaveBeenCalled();
  });

  test("the FIDE title breaks rating ties (C.04.2 initial order)", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "pA", name: "Adler", title: null, startingRank: 1, ratingNational: 2200, ratingInternational: 0 },
      { id: "pZ", name: "Zimmer", title: "FM", startingRank: 2, ratingNational: 2200, ratingInternational: 0 },
    ] as never);
    const res = await callResort(noBodyRequest());
    expect(res.status).toBe(200);
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pZ" }, data: { startingRank: 1 } });
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pA" }, data: { startingRank: 2 } });
  });
});

describe("pre-R1 (no non-PENDING rounds)", () => {
  test("resorts without reading the body and re-ranks by the tournament's sort key", async () => {
    const res = await callResort(noBodyRequest());
    expect(res.status).toBe(200);
    // Alice (2000) → rank 1, Bob (1800) → rank 2.
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pA" }, data: { startingRank: 1 } });
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pB" }, data: { startingRank: 2 } });
    // Pre-R1 resorts are routine — no STARTING_RANK_REGENERATED noise.
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("schedule-bound types are allowed pre-R1 (block is mid-tournament only)", async () => {
    mockTournamentFindUnique.mockResolvedValue(tournament("KNOCKOUT") as never);
    const res = await callResort(noBodyRequest());
    expect(res.status).toBe(200);
    expect(mockPlayerUpdate).toHaveBeenCalled();
  });

  test("mode RANDOM shuffles instead of rating-sorting (deterministic under mocked randomness)", async () => {
    // Math.random() = 0 makes Fisher–Yates rotate left by one:
    // [pA, pB] → i=1: swap(1,0) → [pB, pA]. Rating order would be [pA, pB].
    const spy = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const res = await callResort(bodyRequest({ mode: "RANDOM" }));
      expect(res.status).toBe(200);
      expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pB" }, data: { startingRank: 1 } });
      expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pA" }, data: { startingRank: 2 } });
    } finally {
      spy.mockRestore();
    }
  });

  test("unknown mode values fall back to rating sort", async () => {
    const res = await callResort(bodyRequest({ mode: "CHAOS" }));
    expect(res.status).toBe(200);
    expect(mockPlayerUpdate).toHaveBeenCalledWith({ where: { id: "pA" }, data: { startingRank: 1 } });
  });
});

describe("mid-tournament (non-PENDING round exists)", () => {
  beforeEach(() => {
    mockRoundCount.mockResolvedValue(3 as never);
  });

  test.each(["ROUND_ROBIN", "RR_TEAM", "WAM", "KNOCKOUT", "KNOCKOUT_TEAM"])(
    "schedule-bound type %s → 409 REGENERATE_BLOCKED_SCHEDULE_BOUND",
    async (type) => {
      mockTournamentFindUnique.mockResolvedValue(tournament(type) as never);
      const res = await callResort(bodyRequest({ confirmSlug: "my-slug" }));
      expect(res.status).toBe(409);
      // The explained RESORT_SCHEDULE_BOUND block (class ii); `code` and
      // `error` stay what the refusal answered before.
      expect(res.body).toEqual({
        code: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
        error: "regenerateStartingRankBlockedScheduleBound",
        block: {
          code: "RESORT_SCHEDULE_BOUND",
          reason: "reason.RESORT_SCHEDULE_BOUND",
          consequence: null,
          overridable: false,
          ack: null,
          workarounds: [
            { id: "openPairings", kind: "link", label: "workaround.openPairings", href: "/tournaments/t1/pairings" },
            { id: "copyTournament", kind: "link", label: "workaround.copyTournament", href: "/tournaments/t1" },
          ],
        },
      });
      expect(mockPlayerUpdate).not.toHaveBeenCalled();
    },
  );

  test("SWISS without a body → 400 slugConfirmationRequired (malformed JSON tolerated)", async () => {
    const res = await callResort({
      json: () => Promise.reject(new SyntaxError("no body")),
    } as unknown as Request);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugConfirmationRequired" });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("SWISS with the WRONG slug → 400 slugConfirmationRequired", async () => {
    const res = await callResort(bodyRequest({ confirmSlug: "not-my-slug" }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugConfirmationRequired" });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("SWISS with the correct slug resorts and audits only the CHANGED ranks", async () => {
    const res = await callResort(bodyRequest({ confirmSlug: "my-slug" }));
    expect(res.status).toBe(200);
    expect(mockPlayerUpdate).toHaveBeenCalledTimes(2);
    expect(logAudit).toHaveBeenCalledTimes(1);
    const audit = vi.mocked(logAudit).mock.calls[0]![0] as unknown as {
      type: string;
      payload: { ranks: unknown; reason: string };
    };
    expect(audit.type).toBe("STARTING_RANK_REGENERATED");
    expect(audit.payload.reason).toBe("manual");
    expect(audit.payload.ranks).toEqual([
      { playerId: "pA", old: 2, new: 1 },
      { playerId: "pB", old: 1, new: 2 },
    ]);
  });

  test("no audit row when the resort is a no-op (ranks already correct)", async () => {
    mockPlayerFindMany.mockResolvedValue([
      { id: "pA", name: "Alice", startingRank: 1, ratingNational: 2000, ratingInternational: 0 },
      { id: "pB", name: "Bob", startingRank: 2, ratingNational: 1800, ratingInternational: 0 },
    ] as never);
    const res = await callResort(bodyRequest({ confirmSlug: "my-slug" }));
    expect(res.status).toBe(200);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

// R7: under ACTIVE FIDE mode, changing pairing numbers in a non-conform way
// (random draw at any time, any re-rank after round 1) is locked like the
// other FIDE-mode actions; break-glass revokes the mode in the same tx.
describe("FIDE mode lock", () => {
  const fideSwiss = () => ({ ...tournament("SWISS"), fideMode: "ACTIVE" });

  test("pre-R1 RANDOM → 409 FIDE_MODE_LOCKED, nothing written", async () => {
    mockTournamentFindUnique.mockResolvedValue(fideSwiss() as never);
    const res = await callResort(bodyRequest({ mode: "RANDOM" }));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "FIDE_MODE_LOCKED", error: "fideModeActionBlocked" });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("mid-tournament rating re-rank (with slug) → 409 FIDE_MODE_LOCKED", async () => {
    mockTournamentFindUnique.mockResolvedValue(fideSwiss() as never);
    mockRoundCount.mockResolvedValue(2 as never);
    const res = await callResort(bodyRequest({ confirmSlug: "my-slug" }));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "FIDE_MODE_LOCKED" });
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  test("pre-R1 rating resort (also with another criterion) stays allowed", async () => {
    mockTournamentFindUnique.mockResolvedValue(fideSwiss() as never);
    expect((await callResort(noBodyRequest())).status).toBe(200);
    expect((await callResort(bodyRequest({ sortingDisplay: "INTERNATIONAL_RATING" }))).status).toBe(200);
  });

  test("breakGlass: RANDOM proceeds and FIDE mode is revoked in the same transaction", async () => {
    mockTournamentFindUnique.mockResolvedValue(fideSwiss() as never);
    const res = await callResort(bodyRequest({ mode: "RANDOM", breakGlass: true }));
    expect(res.status).toBe(200);
    expect(mockTxTournamentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ fideMode: "REVOKED" }) }),
    );
    expect(mockPlayerUpdate).toHaveBeenCalled();
  });
});

describe("not found", () => {
  test("nonexistent tournament → 404 tournamentNotFound", async () => {
    mockTournamentFindUnique.mockResolvedValue(null as never);
    const res = await callResort(noBodyRequest());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "tournamentNotFound" });
  });
});
