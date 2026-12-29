import { describe, test, expect, vi } from "vitest";

/**
 * Placement-bracket stage wiring (Phase 6/7 of
 * docs/plans/multi-stage-pipeline.md §Placement bracket).
 *
 * The pure engine in src/lib/knockout/placement-bracket.ts is already committed
 * and tested. What is new here is the *stage* layer: turning a stage's
 * `StageSlot` roster plus the `Round`/`Pairing` rows already in the database
 * back into the engine's round chain, so the rounds route can ask "which round
 * do I generate next, is the bracket done, what is the final order".
 *
 * The reconstruction is deliberately result-driven rather than stored: a
 * placement round's structure is a pure function of the roster and the previous
 * rounds' winners (the module doc's compression proof), so nothing about the
 * bracket has to be persisted beyond what KO already persists —
 * `koBracketType` + `koRoundIndex` on the round and `koBracketSlot` on the
 * pairing.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { generatePlacementRound1, generatePlacementNextRound } from "@/lib/knockout";
import type { PlacementRound } from "@/lib/knockout";
import {
  PLACEMENT_BRACKET_TYPE,
  buildPlacementStageState,
  placementMatchLabels,
  placementNonPow2FromConfig,
  placementPartialRanking,
  placementRosterFromSlots,
  type PlacementRoundRow,
} from "@/lib/stages/placement";

const EIGHT = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

/**
 * DB rows for a placement round where the FIRST-listed side of every match
 * (white) wins. `status` lets a test leave the last round unfinished.
 */
function rowFor(
  plan: PlacementRound,
  roundNumber: number,
  status = "COMPLETED",
  winnerPicker: (a: string, b: string) => string = (a) => a,
): PlacementRoundRow {
  const pairings = plan.matches
    .filter((m) => m.kind !== "EMPTY")
    .map((m) => {
      const white = m.playerAId ?? m.playerBId!;
      const black = m.kind === "BYE" ? null : (m.playerBId ?? null);
      const winner = black === null ? white : winnerPicker(white, black);
      return {
        koBracketSlot: m.slotNumber,
        koMatchNumber: 1,
        whitePlayerId: white,
        blackPlayerId: black,
        result:
          black === null
            ? "BYE"
            : winner === white
              ? "WHITE_WIN"
              : "BLACK_WIN",
      };
    });
  return {
    id: `r${roundNumber}`,
    roundNumber,
    status,
    koRoundIndex: plan.roundIndex,
    koManualResolutions: null,
    pairings,
  };
}

/** Play `count` complete rounds of an 8-player bracket, white always winning. */
function playedRows(count: number, roster = EIGHT): PlacementRoundRow[] {
  const rows: PlacementRoundRow[] = [];
  let plan = generatePlacementRound1(roster);
  for (let r = 0; r < count; r++) {
    const row = rowFor(plan, r + 1);
    rows.push(row);
    if (r < count - 1) {
      plan = generatePlacementNextRound(
        plan,
        row.pairings
          .filter((p) => p.blackPlayerId !== null)
          .map((p) => ({
            slotNumber: p.koBracketSlot!,
            winnerId: p.result === "WHITE_WIN" ? p.whitePlayerId : p.blackPlayerId!,
          })),
      );
    }
  }
  return rows;
}

function state(rows: PlacementRoundRow[], roster = EIGHT, nonPow2: "BYES" | "REJECT" = "BYES") {
  return buildPlacementStageState({ roster, nonPow2, rows });
}

describe("placementRosterFromSlots", () => {
  test("returns playerIds in seed order", () => {
    expect(
      placementRosterFromSlots(
        [
          { seed: 2, playerId: "b", teamId: null },
          { seed: 1, playerId: "a", teamId: null },
          { seed: 3, playerId: "c", teamId: null },
        ] as never,
        "s1",
      ),
    ).toEqual(["a", "b", "c"]);
  });

  test("a team roster is refused — placement brackets are individual-only in v1", () => {
    expect(() =>
      placementRosterFromSlots(
        [{ seed: 1, playerId: null, teamId: "team-a" }] as never,
        "s1",
      ),
    ).toThrowError(expect.objectContaining({ code: "TEAM_PLACEMENT_UNSUPPORTED" }));
  });

  test("an empty roster is EMPTY_ROSTER, not a 2-player bracket", () => {
    expect(() => placementRosterFromSlots([], "s1")).toThrowError(
      expect.objectContaining({ code: "EMPTY_ROSTER" }),
    );
  });
});

describe("placementNonPow2FromConfig", () => {
  test("reads the authored policy", () => {
    expect(placementNonPow2FromConfig({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" })).toBe(
      "REJECT",
    );
  });

  test("defaults to BYES for a legacy/empty config", () => {
    expect(placementNonPow2FromConfig({})).toBe("BYES");
    expect(placementNonPow2FromConfig(null)).toBe("BYES");
  });
});

describe("buildPlacementStageState — sizing", () => {
  test("8 players → 3 rounds, no byes", () => {
    const s = state([]);
    expect(s).toMatchObject({ playerCount: 8, bracketSize: 8, totalRounds: 3 });
    expect(s.nextRound?.roundIndex).toBe(0);
    expect(s.complete).toBe(false);
    expect(s.ranking).toBeNull();
  });

  test("10 players pad to 16 and hand the 6 byes to the top seeds", () => {
    const roster = Array.from({ length: 10 }, (_, i) => `q${i + 1}`);
    const s = state([], roster);
    expect(s).toMatchObject({ playerCount: 10, bracketSize: 16, totalRounds: 4 });
    const byes = s.nextRound!.matches.filter((m) => m.kind === "BYE");
    expect(byes).toHaveLength(6);
    // The byes land on the top six seeds. Their ORDER follows the bracket order
    // (q1, q4, q5, q2, …), not the seed order — what matters is WHO gets them.
    expect(byes.map((m) => m.playerAId ?? m.playerBId).sort()).toEqual([
      "q1",
      "q2",
      "q3",
      "q4",
      "q5",
      "q6",
    ]);
  });

  test("nonPow2 REJECT refuses a non-power-of-two roster", () => {
    expect(() => state([], ["a", "b", "c"], "REJECT")).toThrowError(
      expect.objectContaining({ code: "PLACEMENT_NON_POWER_OF_TWO" }),
    );
  });
});

describe("buildPlacementStageState — round chain", () => {
  test("after round 1 the next round splits winners and losers", () => {
    const s = state(playedRows(1));
    expect(s.nextRound?.roundIndex).toBe(1);
    expect(s.nextRound!.subBrackets.map((b) => [b.placeFrom, b.effectivePlaceTo])).toEqual([
      [1, 4],
      [5, 8],
    ]);
    expect(s.complete).toBe(false);
  });

  test("a created-but-unfinished round blocks generation", () => {
    const rows = playedRows(1);
    rows[0] = { ...rows[0], status: "PAIRED" };
    const s = state(rows);
    expect(s.nextRound).toBeNull();
    expect(s.incompleteRoundIndex).toBe(0);
  });

  test("all rounds played → complete, with every place 1..8 decided exactly once", () => {
    const s = state(playedRows(3));
    expect(s.complete).toBe(true);
    expect(s.nextRound).toBeNull();
    expect(s.ranking).toEqual([
      { playerId: "p1", rank: 1 },
      { playerId: "p2", rank: 2 },
      { playerId: "p4", rank: 3 },
      { playerId: "p3", rank: 4 },
      { playerId: "p8", rank: 5 },
      { playerId: "p7", rank: 6 },
      { playerId: "p5", rank: 7 },
      { playerId: "p6", rank: 8 },
    ]);
  });

  test("a drawn match is reported for arbiter resolution instead of guessing a winner", () => {
    const plan = generatePlacementRound1(EIGHT);
    const row = rowFor(plan, 1);
    row.pairings[0] = { ...row.pairings[0], result: "DRAW" };
    const s = state([row]);
    expect(s.nextRound).toBeNull();
    expect(s.tiedMatches).toEqual([
      {
        roundNumber: 1,
        slotNumber: 1,
        whitePlayerId: "p1",
        blackPlayerId: "p8",
      },
    ]);
  });

  test("a stored manual resolution un-blocks a drawn match", () => {
    const plan = generatePlacementRound1(EIGHT);
    const row = rowFor(plan, 1);
    row.pairings[0] = { ...row.pairings[0], result: "DRAW" };
    row.koManualResolutions = [{ slotNumber: 1, winnerId: "p8" }];
    const s = state([row]);
    expect(s.tiedMatches).toEqual([]);
    expect(s.nextRound?.roundIndex).toBe(1);
    // p8 won, so it sits in the upper (places 1–4) sub-bracket.
    const upper = s.nextRound!.subBrackets[0].slots.map((sl) => sl.playerId);
    expect(upper).toContain("p8");
    expect(upper).not.toContain("p1");
  });

  test("rows are tolerated in any order (koRoundIndex is the key, not row order)", () => {
    const rows = playedRows(2);
    const s = state([rows[1], rows[0]]);
    expect(s.nextRound?.roundIndex).toBe(2);
  });
});

describe("placementMatchLabels", () => {
  test("round 1 of eight is one 1–8 range", () => {
    const labels = placementMatchLabels(generatePlacementRound1(EIGHT));
    expect(labels).toHaveLength(4);
    expect(new Set(labels.map((l) => JSON.stringify(l.label)))).toEqual(
      new Set([JSON.stringify({ type: "placement", placeFrom: 1, placeTo: 8, key: "placeRange" })]),
    );
  });

  test("the last round names the final, the third-place match and the place deciders", () => {
    const s = state(playedRows(2));
    const labels = placementMatchLabels(s.nextRound!);
    expect(labels.map((l) => [l.slotNumber, l.label!.key, l.label!.placeFrom])).toEqual([
      [1, "final", 1],
      [2, "thirdPlace", 3],
      [3, "placeMatch", 5],
      [4, "placeMatch", 7],
    ]);
  });

  test("phantom-only pairs contribute no label", () => {
    const roster = Array.from({ length: 9 }, (_, i) => `q${i + 1}`);
    // Round 1 of a 9→16 bracket: 7 phantom-only pairs would be meaningless.
    const labels = placementMatchLabels(generatePlacementRound1(roster));
    expect(labels.every((l) => l.label !== null)).toBe(true);
    expect(labels).toHaveLength(8 - 0); // 16 slots → 8 pairs, none fully phantom here
  });
});

describe("placementPartialRanking", () => {
  test("mid-bracket, everybody shares the rank their sub-bracket's range starts at", () => {
    const s = state(playedRows(1));
    const ranking = placementPartialRanking(s.nextRound!);
    const byPlayer = new Map(ranking.map((r) => [r.playerId, r.rank]));
    expect(byPlayer.get("p1")).toBe(1);
    expect(byPlayer.get("p4")).toBe(1);
    expect(byPlayer.get("p8")).toBe(5);
    expect(byPlayer.get("p6")).toBe(5);
    expect(ranking).toHaveLength(8);
  });
});

describe("koBracketType", () => {
  test("placement rounds are stamped with their own bracket type", () => {
    expect(PLACEMENT_BRACKET_TYPE).toBe("PLACEMENT");
  });
});
