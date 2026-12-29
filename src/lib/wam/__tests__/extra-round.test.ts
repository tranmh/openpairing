import { describe, it, expect, vi } from "vitest";
import { calculateWamGroupStandings } from "../standings";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
  },
}));

/**
 * WAM with an extra round made by hand after the group schedule
 * (docs/plans/arbiter-flexibility.md, Phase 2 — "WAM standings with an
 * appended manual round", listed as unverified in the plan).
 *
 * WAM standings are per group: a game counts for a group when both players
 * belong to it (or for a bye). So an extra round pairing players of the same
 * group scores like any group game; a game across groups counts in neither
 * group (the pairing editor explains that before saving: WAM_CROSS_GROUP_GAME).
 */
const groupA = [
  { id: "a1", name: "A1", rating: 2000, startingRank: 1 },
  { id: "a2", name: "A2", rating: 1900, startingRank: 2 },
  { id: "a3", name: "A3", rating: 1800, startingRank: 3 },
];

const schedule = [
  { roundNumber: 1, pairings: [{ whitePlayerId: "a1", blackPlayerId: "a2", result: "DRAW" as const }, { whitePlayerId: "a3", blackPlayerId: null, result: "BYE" as const }] },
  { roundNumber: 2, pairings: [{ whitePlayerId: "a2", blackPlayerId: "a3", result: "DRAW" as const }, { whitePlayerId: "a1", blackPlayerId: null, result: "BYE" as const }] },
  { roundNumber: 3, pairings: [{ whitePlayerId: "a3", blackPlayerId: "a1", result: "DRAW" as const }, { whitePlayerId: "a2", blackPlayerId: null, result: "BYE" as const }] },
];

function scores(rounds: typeof schedule | { roundNumber: number; pairings: { whitePlayerId: string; blackPlayerId: string | null; result: "WHITE_WIN" | "DRAW" | "BYE" }[] }[]) {
  const { rows } = calculateWamGroupStandings({ players: groupA, rounds, tiebreakTypes: [], pointsForBye: 1 });
  return Object.fromEntries(rows.map((r) => [r.playerId, r.score]));
}

describe("WAM standings with an extra round made by hand", () => {
  it("a game within the group in the extra round counts", () => {
    expect(scores(schedule)).toEqual({ a1: 2, a2: 2, a3: 2 });
    const extra = [
      ...schedule,
      { roundNumber: 4, pairings: [{ whitePlayerId: "a1", blackPlayerId: "a2", result: "WHITE_WIN" as const }] },
    ];
    expect(scores(extra)).toEqual({ a1: 3, a2: 2, a3: 2 });
  });

  it("a game across groups in the extra round counts in neither group", () => {
    const extra = [
      ...schedule,
      { roundNumber: 4, pairings: [{ whitePlayerId: "a1", blackPlayerId: "b1", result: "WHITE_WIN" as const }] },
    ];
    expect(scores(extra)).toEqual({ a1: 2, a2: 2, a3: 2 });
  });
});

describe("calculateWamStandings — the group's round count follows an extra round", () => {
  it("totalRounds is never below the rounds the group completed", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ pointsForBye: 1 } as never);
    vi.mocked(db.player.findMany).mockResolvedValue(
      groupA.map((p) => ({ id: p.id, name: p.name, active: true, ratingNational: p.rating, startingRank: p.startingRank, group: "A", pointsAdd: null })) as never,
    );
    vi.mocked(db.tiebreakConfig.findMany).mockResolvedValue([]);
    vi.mocked(db.round.findMany).mockResolvedValue([
      ...schedule,
      { roundNumber: 4, pairings: [{ whitePlayerId: "a1", blackPlayerId: "a2", result: "WHITE_WIN" }] },
    ] as never);
    const { calculateWamStandings } = await import("../wam-calculator");
    const { groups } = await calculateWamStandings("t1");
    expect(groups[0]).toMatchObject({ groupName: "A", completedRounds: 4, totalRounds: 4 });
  });
});
