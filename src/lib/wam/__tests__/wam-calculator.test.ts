import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Batch 08 audit: direct coverage for wam-calculator.ts (GAP file) ─────
//
// calculateWamStandings had no direct tests — only the pure per-group
// standings core (standings.test.ts) and route-level mocks. This exercises
// the DB orchestration: grouping by Player.group, alphabetical group order,
// per-group round counting, totalRounds via getRoundCount, the withdrawn
// mapping (!active), pointsForBye passthrough, and tiebreak-config wiring.
// The db mock follows the sibling pattern (profile-chips, ko-calculator).

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { calculateWamStandings } from "../wam-calculator";
import type { GameResult } from "@/generated/prisma/client";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockPlayers = vi.mocked(db.player.findMany);
const mockTiebreaks = vi.mocked(db.tiebreakConfig.findMany);
const mockRounds = vi.mocked(db.round.findMany);

interface FixturePlayer {
  id: string;
  name: string;
  active: boolean;
  ratingNational: number;
  startingRank: number;
  group: string | null;
  pointsAdd: number | null;
}

function player(
  id: string,
  group: string | null,
  startingRank: number,
  overrides: Partial<FixturePlayer> = {},
): FixturePlayer {
  return {
    id,
    name: `Player ${id}`,
    active: true,
    ratingNational: 2000 - startingRank * 50,
    startingRank,
    group,
    pointsAdd: null,
    ...overrides,
  };
}

function pairing(
  whitePlayerId: string,
  blackPlayerId: string | null,
  result: GameResult,
) {
  return { whitePlayerId, blackPlayerId, result };
}

/**
 * Fixture: two groups + one ungrouped player.
 *  - Group "A": p1..p4 (4 players → 3 rounds). Plays in rounds 1–3.
 *  - Group "B": q1..q3 (3 players → 3 rounds incl. byes). Plays rounds 1–2
 *    only (round 3 not yet played) → completedRounds must be 2, not 3.
 *  - r1 has group NULL and must not appear anywhere.
 * Deliberately listed with "B" players first — output order must still be A, B.
 */
function installFixtures(opts: { p4Active?: boolean } = {}) {
  mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
  mockPlayers.mockResolvedValue([
    player("q1", "B", 5),
    player("q2", "B", 6),
    player("q3", "B", 7),
    player("p1", "A", 1),
    player("p2", "A", 2),
    player("p3", "A", 3),
    player("p4", "A", 4, { active: opts.p4Active ?? true }),
    player("r1", null, 8),
  ] as never);
  mockTiebreaks.mockResolvedValue([
    { tiebreakType: "SONNEBORN_BERGER", priority: 1 },
  ] as never);
  mockRounds.mockResolvedValue([
    {
      roundNumber: 1,
      pairings: [
        pairing("p1", "p2", "WHITE_WIN"),
        pairing("p3", "p4", "WHITE_WIN"),
        pairing("q1", "q2", "WHITE_WIN"),
        pairing("q3", null, "BYE"),
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        pairing("p1", "p3", "WHITE_WIN"),
        pairing("p2", "p4", "WHITE_WIN"),
        pairing("q1", "q3", "DRAW"),
        pairing("q2", null, "BYE"),
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        pairing("p1", "p4", "WHITE_WIN"),
        pairing("p2", "p3", "WHITE_WIN"),
        // no group-B pairings: their last round is still open
      ],
    },
  ] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateWamStandings", () => {
  it("throws when the tournament does not exist", async () => {
    mockTournament.mockResolvedValue(null);
    await expect(calculateWamStandings("nope")).rejects.toThrow(
      "Tournament not found",
    );
  });

  it("only COMPLETED rounds are loaded, in round order", async () => {
    installFixtures();
    await calculateWamStandings("t1");
    expect(mockRounds).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1", status: "COMPLETED" },
        orderBy: { roundNumber: "asc" },
      }),
    );
  });

  it("groups sort alphabetically regardless of player load order; ungrouped players are dropped", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    expect(result.groups.map((g) => g.groupName)).toEqual(["A", "B"]);
    expect(result.groups.map((g) => g.playerCount)).toEqual([4, 3]);
    const allIds = result.groups.flatMap((g) =>
      g.standings.rows.map((r) => r.playerId),
    );
    expect(allIds).not.toContain("r1");
    expect(allIds).toHaveLength(7);
  });

  it("totalRounds follows getRoundCount (even n → n−1, odd n → n)", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    expect(result.groups[0].totalRounds).toBe(3); // 4 players → 3
    expect(result.groups[1].totalRounds).toBe(3); // 3 players → 3 (with byes)
  });

  it("completedRounds counts only rounds where the group actually played (bye pairings count)", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    expect(result.groups[0].completedRounds).toBe(3); // A played all 3
    // B appears in rounds 1 and 2 only — round 2 via q1–q3 game AND q2's
    // bye pairing (blackPlayerId null must not crash the membership check).
    expect(result.groups[1].completedRounds).toBe(2);
  });

  it("a round whose ONLY group pairing is a bye still counts as completed for that group", async () => {
    // Realistic shape: 3-player group where the round's game could not be
    // played (both opponents withdrawn/unpaired) and only the bye row exists.
    mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
    mockPlayers.mockResolvedValue([
      player("q1", "B", 1),
      player("q2", "B", 2),
      player("q3", "B", 3),
    ] as never);
    mockTiebreaks.mockResolvedValue([] as never);
    mockRounds.mockResolvedValue([
      { roundNumber: 1, pairings: [pairing("q3", null, "BYE")] },
    ] as never);

    const result = await calculateWamStandings("t1");

    expect(result.groups[0].completedRounds).toBe(1);
    const q3 = result.groups[0].standings.rows.find(
      (r) => r.playerId === "q3",
    )!;
    expect(q3.score).toBe(1); // pointsForBye
  });

  // Altbach FINDING-32: an accepted cross-group game counts in no group
  // table, so it lengthens neither group.
  it("a cross-group game in an extra round counts as a round of neither group", async () => {
    installFixtures();
    const played = (await db.round.findMany()) as unknown[];
    mockRounds.mockResolvedValue([
      ...played,
      { roundNumber: 4, pairings: [pairing("p1", "q1", "WHITE_WIN")] },
    ] as never);
    const result = await calculateWamStandings("t1");

    expect(result.groups[0]).toMatchObject({ groupName: "A", completedRounds: 3, totalRounds: 3 });
    expect(result.groups[1]).toMatchObject({ groupName: "B", completedRounds: 2, totalRounds: 3 });
    // …and its points count in neither table.
    const p1 = result.groups[0].standings.rows.find((r) => r.playerId === "p1")!;
    expect(p1.score).toBe(3);
  });

  it("computes per-group scores with pointsForBye and shared ranks", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    const a = result.groups[0].standings.rows;
    // p1 won all three games.
    expect(a[0]).toMatchObject({ playerId: "p1", score: 3, rank: 1 });
    expect(a.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(a.map((r) => r.score)).toEqual([3, 2, 1, 0]);

    const b = result.groups[1].standings.rows;
    // q1: 1 + 0.5 = 1.5; q3: bye(1) + 0.5 = 1.5; q2: 0 + bye(1) = 1.
    expect(b.map((r) => r.playerId)).toEqual(["q1", "q3", "q2"]);
    expect(b.map((r) => r.score)).toEqual([1.5, 1.5, 1]);
    // q1/q3 differ on the SB tiebreak? Both share score; ranks must share
    // only when score AND tiebreaks tie — pin the actual shared-rank shape.
    expect(b[2].rank).toBe(3);
    expect(b[0].rank).toBe(1);
  });

  it("cross-group pairings never leak into another group's standings or scores", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    const bScores = result.groups[1].standings.rows.map((r) => r.score);
    // Group A's 6 decisive games contribute nothing to group B totals.
    expect(bScores.reduce((s, v) => s + v, 0)).toBe(4);
  });

  it("maps !active to withdrawn on the standings rows", async () => {
    installFixtures({ p4Active: false });
    const result = await calculateWamStandings("t1");

    const rows = result.groups[0].standings.rows;
    const p4 = rows.find((r) => r.playerId === "p4")!;
    expect(p4.withdrawn).toBe(true);
    expect(rows.filter((r) => r.withdrawn)).toHaveLength(1);
    // Withdrawn players still keep their played-game score (all real losses).
    expect(p4.score).toBe(0);
  });

  it("wires the tiebreak configs (priority order) into the group standings columns", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1");

    for (const group of result.groups) {
      expect(group.standings.tiebreakColumns.map((c) => c.type)).toEqual([
        "SONNEBORN_BERGER",
      ]);
    }
    expect(mockTiebreaks).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      orderBy: { priority: "asc" },
    });
  });

  it("returns no groups when no player has a group assigned", async () => {
    mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
    mockPlayers.mockResolvedValue([player("r1", null, 1)] as never);
    mockTiebreaks.mockResolvedValue([] as never);
    mockRounds.mockResolvedValue([] as never);

    const result = await calculateWamStandings("t1");
    expect(result.groups).toEqual([]);
  });

  it("lists the groups in the WAM group order (numbers as numbers: Gruppe 2 before Gruppe 10)", async () => {
    mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
    mockPlayers.mockResolvedValue([player("p1", "Gruppe 10", 1), player("p2", "Gruppe 2", 2)] as never);
    mockTiebreaks.mockResolvedValue([] as never);
    mockRounds.mockResolvedValue([] as never);
    const result = await calculateWamStandings("t1");
    expect(result.groups.map((g) => g.groupName)).toEqual(["Gruppe 2", "Gruppe 10"]);
  });

  it("a group with zero completed rounds reports 0/N and all-zero scores", async () => {
    mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
    mockPlayers.mockResolvedValue([
      player("p1", "A", 1),
      player("p2", "A", 2),
      player("p3", "A", 3),
      player("p4", "A", 4),
    ] as never);
    mockTiebreaks.mockResolvedValue([] as never);
    mockRounds.mockResolvedValue([] as never);

    const result = await calculateWamStandings("t1");
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].completedRounds).toBe(0);
    expect(result.groups[0].totalRounds).toBe(3);
    expect(result.groups[0].standings.rows.map((r) => r.score)).toEqual([
      0, 0, 0, 0,
    ]);
    // Seed order fallback: startingRank ascending.
    expect(result.groups[0].standings.rows.map((r) => r.playerId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
  });
});

// WAM knockout on stages (docs/plans/open-issues-after-refactoring.md A9): a
// knockout stage appended to a WAM tournament keeps `type: "WAM"` and numbers
// its rounds after the group rounds. Its matches are not group games — a final
// between two players of group A must not change group A's table.
describe("calculateWamStandings — the rounds of an appended knockout stage", () => {
  function withKnockoutRound(extra: Record<string, unknown>) {
    installFixtures();
    mockRounds.mockResolvedValueOnce([
      { roundNumber: 1, pairingSystem: "WAM", wamPhase: "GROUP", stage: { pairingSystem: "WAM" }, pairings: [pairing("p1", "p2", "WHITE_WIN"), pairing("p3", "p4", "WHITE_WIN")] },
      { roundNumber: 2, pairingSystem: "WAM", wamPhase: "GROUP", stage: { pairingSystem: "WAM" }, pairings: [pairing("p1", "p3", "WHITE_WIN"), pairing("p2", "p4", "WHITE_WIN")] },
      { roundNumber: 3, pairingSystem: "WAM", wamPhase: "GROUP", stage: { pairingSystem: "WAM" }, pairings: [pairing("p1", "p4", "WHITE_WIN"), pairing("p2", "p3", "WHITE_WIN")] },
      // The knockout final: p2 beats p1 — two players of group A.
      { roundNumber: 4, ...extra, pairings: [pairing("p2", "p1", "WHITE_WIN")] },
    ] as never);
  }

  it.each([
    ["a stamped KNOCKOUT round", { pairingSystem: "KNOCKOUT", wamPhase: null, stage: { pairingSystem: "KNOCKOUT" } }],
    ["an unstamped round in a KNOCKOUT stage", { pairingSystem: null, wamPhase: null, stage: { pairingSystem: "KNOCKOUT" } }],
    ["a round of a placement bracket stage", { pairingSystem: "PLACEMENT_BRACKET", wamPhase: null, stage: { pairingSystem: "PLACEMENT_BRACKET" } }],
  ])("%s counts in no group table", async (_label, extra) => {
    withKnockoutRound(extra);
    const result = await calculateWamStandings("t1");
    const groupA = result.groups[0];
    expect(groupA.completedRounds).toBe(3);
    const p1 = groupA.standings.rows.find((r) => r.playerId === "p1")!;
    const p2 = groupA.standings.rows.find((r) => r.playerId === "p2")!;
    expect(p1.score).toBe(3);
    expect(p2.score).toBe(2);
    expect(groupA.standings.rows[0].playerId).toBe("p1");
  });

  it("rounds of the WAM stage (stamped or not) still count", async () => {
    withKnockoutRound({ pairingSystem: null, wamPhase: null, stage: null });
    const result = await calculateWamStandings("t1");
    // An unstamped round outside any stage is a group round, as before stages.
    expect(result.groups[0].completedRounds).toBe(4);
  });

  it("upToRound folds the group rounds up to that round only", async () => {
    installFixtures();
    const result = await calculateWamStandings("t1", { upToRound: 1 });
    expect(result.groups[0].completedRounds).toBe(1);
    expect(result.groups[0].standings.rows.find((r) => r.playerId === "p1")!.score).toBe(1);
  });
});

// Review finding 8 (WAM knockout on stages): "standings after round N" reads
// a withdrawn player's credit cut-off from EVERY completed group round, and
// folds only rounds 1..N — as the classic calculator does.
describe("calculateWamStandings — upToRound and a withdrawal after round N", () => {
  it("a player with the bye in round 1 who plays round 2 and then withdraws keeps the bye credit after round 1", async () => {
    mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
    mockPlayers.mockResolvedValue([
      player("a", "A", 1),
      player("b", "A", 2),
      player("c", "A", 3),
      player("d", "A", 4),
      player("x", "A", 5, { active: false }),
    ] as never);
    mockTiebreaks.mockResolvedValue([] as never);
    mockRounds.mockResolvedValue([
      { roundNumber: 1, pairingSystem: "WAM", wamPhase: "GROUP", stage: null, pairings: [pairing("a", "b", "DRAW"), pairing("c", "d", "DRAW"), pairing("x", null, "BYE")] },
      { roundNumber: 2, pairingSystem: "WAM", wamPhase: "GROUP", stage: null, pairings: [pairing("x", "a", "DRAW"), pairing("b", "c", "DRAW"), pairing("d", null, "BYE")] },
    ] as never);

    const after1 = await calculateWamStandings("t1", { upToRound: 1 });
    const x1 = after1.groups[0].standings.rows.find((r) => r.playerId === "x")!;
    expect(x1.score).toBe(1);

    const after2 = await calculateWamStandings("t1");
    const x2 = after2.groups[0].standings.rows.find((r) => r.playerId === "x")!;
    expect(x2.score).toBe(1.5);
  });
});

// Review finding 9 (WAM knockout on stages): only bracket rounds (a knockout
// or placement system, or a legacy non-GROUP wamPhase) are outside the group
// tables. A WAM tournament whose single implicit stage pairs another system
// (STAGE_TYPE_MISMATCH: the footprint of a type change that did not sync the
// stage) still has its group games in its group tables.
describe("calculateWamStandings — a WAM whose implicit stage pairs another system (STAGE_TYPE_MISMATCH)", () => {
  const swissStage = { pairingSystem: "SWISS", isPlayoff: false, config: {} };

  it("the fixture is the mismatch the overview explains", async () => {
    const { implicitStageTypeMismatch } = await import("@/lib/stages/type-mismatch");
    expect(implicitStageTypeMismatch([swissStage], "WAM")).toBe("SWISS");
  });

  it.each([
    ["unstamped, in the SWISS stage", { pairingSystem: null, stage: { pairingSystem: "SWISS" } }],
    ["stamped SWISS", { pairingSystem: "SWISS", stage: { pairingSystem: "SWISS" } }],
    ["stamped ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", stage: { pairingSystem: "ROUND_ROBIN" } }],
  ])("a group game %s counts in its group table", async (_label, shape) => {
    installFixtures();
    mockRounds.mockResolvedValueOnce([
      { roundNumber: 1, wamPhase: null, ...shape, pairings: [pairing("p1", "p2", "WHITE_WIN"), pairing("p3", "p4", "DRAW")] },
    ] as never);
    const result = await calculateWamStandings("t1");
    const groupA = result.groups[0];
    expect(groupA.completedRounds).toBe(1);
    expect(groupA.standings.rows.find((r) => r.playerId === "p1")!.score).toBe(1);
  });

  it("a legacy knockout-phase round (wamPhase other than GROUP) still counts in no group table", async () => {
    installFixtures();
    mockRounds.mockResolvedValueOnce([
      { roundNumber: 1, wamPhase: "KNOCKOUT", pairingSystem: null, stage: null, pairings: [pairing("p1", "p2", "WHITE_WIN")] },
    ] as never);
    const result = await calculateWamStandings("t1");
    expect(result.groups[0].completedRounds).toBe(0);
  });
});
