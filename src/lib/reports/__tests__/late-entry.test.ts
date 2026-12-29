import { describe, it, expect } from "vitest";
import { buildCrosstableMatrix } from "../crosstable";
import { buildProgressTable, formatProgressCell } from "../progress";
import { buildContext } from "@/lib/tiebreak/context";

/**
 * Crosstable and progress table with late entrants
 * (docs/plans/arbiter-flexibility.md, Phase 4). L joined after round 2 with
 * a zero-point bye (R1) and a half-point bye (R2) — the late-entry bye rows
 * `{ white: L, black: null }` — then won R3 with black against p4; M joined
 * with two full-point byes and drew R3 against p1.
 *
 * - Progress table: each bye round is a "bye" cell with its symbol
 *   ("-" zero-point, "½" half-point, "+" full-point) and its points; the
 *   running total equals the standings score (buildContext).
 * - Crosstable (player × player matrix): only games against an opponent have
 *   a cell — a bye has no opponent column, so L's row holds only the R3 game;
 *   the bye points are in the row's score (the standings score passed in).
 */

const g = (whitePlayerId: string, blackPlayerId: string | null, result: string) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

const ROUNDS = [
  { roundNumber: 1, pairings: [g("p1", "p2", "WHITE_WIN"), g("p3", "p4", "DRAW"), g("L", null, "ZERO_POINT_BYE"), g("M", null, "BYE")] },
  { roundNumber: 2, pairings: [g("p1", "p3", "DRAW"), g("p2", "p4", "WHITE_WIN"), g("L", null, "HALF_POINT_BYE"), g("M", null, "BYE")] },
  { roundNumber: 3, pairings: [g("M", "p1", "DRAW"), g("p2", "p3", "BLACK_WIN"), g("p4", "L", "BLACK_WIN")] },
];

// Standings order: M 2.5, p1 2, p3 2, L 1.5, p2 1, p4 0.5.
const STANDINGS = [
  { playerId: "M", name: "M", rating: 1800, rank: 1, score: 2.5 },
  { playerId: "p1", name: "p1", rating: 2050, rank: 2, score: 2 },
  { playerId: "p3", name: "p3", rating: 1950, rank: 3, score: 2 },
  { playerId: "L", name: "L", rating: 1850, rank: 4, score: 1.5 },
  { playerId: "p2", name: "p2", rating: 2000, rank: 5, score: 1 },
  { playerId: "p4", name: "p4", rating: 1900, rank: 6, score: 0.5 },
];

const COLORS = { white: "w", black: "b" };

describe("progress table with late entrants", () => {
  const table = buildProgressTable(STANDINGS, ROUNDS);
  const row = (id: string) => table.rows.find((r) => r.playerId === id)!;

  it("L: '-' and '½' bye cells with their points, then the R3 win; running total 0, 0.5, 1.5", () => {
    const cells = row("L").cells;
    expect(cells.map((c) => c.kind)).toEqual(["bye", "bye", "game"]);
    expect(cells.map((c) => c.points)).toEqual([0, 0.5, 1]);
    expect(cells.map((c) => c.cumulative)).toEqual([0, 0.5, 1.5]);
    // p4 is row 6.
    expect(cells.map((c) => formatProgressCell(c, COLORS))).toEqual(["-", "½", "6b1"]);
  });

  it("M: '+' '+' then a draw; running total 1, 2, 2.5", () => {
    const cells = row("M").cells;
    expect(cells.map((c) => formatProgressCell(c, COLORS))).toEqual(["+", "+", "2w½"]);
    expect(cells.map((c) => c.cumulative)).toEqual([1, 2, 2.5]);
  });

  it("the last running total of every row equals the standings score of buildContext", () => {
    const ctx = buildContext(
      STANDINGS.map((s) => ({
        id: s.playerId,
        name: s.name,
        ratingNational: s.rating,
        ratingInternational: 0,
        startingRank: 1,
        rankCorrection: null,
        pointsAdd: null,
      })) as never,
      ROUNDS as never,
      { pairingsAccordingTo: "GAME_POINTS_1_HALF_0", sortingDisplay: "NATIONAL_RATING", pointsForBye: 1 },
    );
    for (const r of table.rows) {
      expect(r.cells.at(-1)!.cumulative, r.playerId).toBe(ctx.playerScores.get(r.playerId));
      expect(r.cells.at(-1)!.cumulative, r.playerId).toBe(r.score);
    }
  });

  it("a late entrant withdrawn later keeps the byes of the rounds before (as in the standings; FINDING-22)", () => {
    const withdrawn = buildProgressTable(
      STANDINGS.map((s) => (s.playerId === "L" ? { ...s, withdrawn: true } : s)),
      ROUNDS,
    );
    const cells = withdrawn.rows.find((r) => r.playerId === "L")!.cells;
    expect(cells.map((c) => c.points)).toEqual([0, 0.5, 1]);
    expect(cells.map((c) => c.cumulative)).toEqual([0, 0.5, 1.5]);
  });
});

describe("crosstable with late entrants", () => {
  const rows = buildCrosstableMatrix(STANDINGS, ROUNDS);
  const row = (id: string) => rows.find((r) => r.playerId === id)!;
  const filled = (id: string) =>
    row(id)
      .cells.map((c, j) => (c && c.results.length > 0 ? `${rows[j].playerId}:${c.results.map((x) => `${x.roundNumber}${x.score}`).join(",")}` : null))
      .filter(Boolean);

  it("L's row: only the R3 game against p4; the bye points are in its score", () => {
    expect(filled("L")).toEqual(["p4:31"]);
    expect(row("L").score).toBe(1.5);
  });

  it("M's row: only the R3 draw against p1", () => {
    expect(filled("M")).toEqual(["p1:3½"]);
    expect(row("M").score).toBe(2.5);
  });

  it("no other player has a cell against L or M except their R3 opponents", () => {
    expect(filled("p4")).toContain("L:30");
    expect(filled("p1")).toContain("M:3½");
    for (const id of ["p2", "p3"]) {
      expect(filled(id).some((c) => c!.startsWith("L:") || c!.startsWith("M:")), id).toBe(false);
    }
  });
});
