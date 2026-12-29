import { describe, it, expect } from "vitest";
import {
  buildKnockoutProgressTable,
  formatKnockoutProgressCell,
  knockoutProgressColumnLabel,
  type KnockoutProgressGame,
  type KnockoutProgressRoundInput,
  type KnockoutProgressTable,
} from "../knockout-progress";
import { buildBracketRanking, gamePoints } from "@/lib/knockout/bracket-ranking";
import type { KoGrandFinalMode } from "@/lib/knockout/types";
import { ids, mulberry32, simulateArbiterDoubleElim } from "@/lib/knockout/__tests__/helpers/de-arbiter-sim";

/**
 * A06 — the knockout progress table (Fortschrittstabelle) of a double
 * elimination as the arbiter prints it: one column per bracket round, rows by
 * the bracket ranking, each cell naming the opponent's row; a player's
 * cells are empty in the other bracket's rounds and after going out.
 */

const LABELS = { white: "w", black: "b", tiebreak: (own: string, opp: string) => `TB ${own}–${opp}` };
const KO_T = (key: string, params?: Record<string, unknown>) => `ko:${key}${params ? JSON.stringify(params) : ""}`;
const REP_T = (key: string, params?: Record<string, unknown>) => `rep:${key}${params ? JSON.stringify(params) : ""}`;
const labelsOf = (table: KnockoutProgressTable) =>
  table.columns.map((c) => knockoutProgressColumnLabel(c, table, { knockout: KO_T as never, reports: REP_T as never }));

function game(slot: number, a: string, b: string | null, result: string, matchNumber = 1): KnockoutProgressGame {
  const pts = b === null ? { white: 0, black: 0, open: 0 } : gamePoints(result);
  return { slot, matchNumber, a, b, aScore: pts.white, bScore: pts.black, open: pts.open, result };
}
function round(n: number, type: string | null, index: number | null, games: KnockoutProgressGame[], extra: Partial<KnockoutProgressRoundInput> = {}): KnockoutProgressRoundInput {
  return { roundNumber: n, koBracketType: type, koRoundIndex: index, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, games, ...extra };
}
function ranksOf(rounds: KnockoutProgressRoundInput[], mode: KoGrandFinalMode = "SINGLE_FINAL", withdrawn?: Set<string>) {
  return new Map(
    buildBracketRanking({ rounds, koTotalRounds: null, doubleElimination: true, grandFinalMode: mode, withdrawn }).map((e) => [e.playerId, e.rank]),
  );
}
const entrants = (list: string[]) => list.map((id) => ({ id, name: id.toUpperCase() }));

describe("progress table of a simulated double elimination, 3..33 entrants", () => {
  const CASES = Array.from({ length: 31 }, (_, i) => [i + 3, i % 2 === 0 ? "SINGLE_FINAL" : "BRACKET_RESET"] as const);

  it.each(CASES)("%i entrants, %s, random results", (n, mode) => {
    const rng = mulberry32(n * 7919);
    const sim = simulateArbiterDoubleElim(ids(n), { mode, whiteWins: () => rng() < 0.5 });
    expect(sim.stuckReason).toBeNull();
    const rounds: KnockoutProgressRoundInput[] = sim.rounds.map((r) => ({
      ...r,
      games: r.games.map((g) => ({ ...g, result: g.b === null ? undefined : g.aScore > g.bScore ? "WHITE_WIN" : "BLACK_WIN" })),
    }));
    const ranks = ranksOf(rounds, mode);
    const table = buildKnockoutProgressTable({ entrants: entrants(ids(n)), rounds, ranks, team: false, doubleElimination: true });

    // One column per round, labelled by bracket.
    expect(table.columns).toHaveLength(rounds.length);
    expect(labelsOf(table)).toEqual(
      rounds.map((r) =>
        r.koBracketType === "WINNER"
          ? `rep:progressKoWinnerRound{"n":${r.koRoundIndex! + 1}}`
          : r.koBracketType === "LOSER"
            ? `rep:progressKoLoserRound{"n":${r.koRoundIndex! + 1}}`
            : r.koBracketType === "GRAND_FINAL"
              ? "ko:roundLabel.grandFinal"
              : "ko:roundLabel.grandFinalReset",
      ),
    );

    // Rows: everybody once, by rank, starting order within a rank.
    expect(table.rows.map((r) => r.position)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(new Set(table.rows.map((r) => r.entrantId)).size).toBe(n);
    for (let i = 1; i < n; i++) {
      const [x, y] = [table.rows[i - 1], table.rows[i]];
      expect(x.rank <= y.rank).toBe(true);
      if (x.rank === y.rank) expect(Number(x.entrantId.slice(1))).toBeLessThan(Number(y.entrantId.slice(1)));
    }
    expect(table.rows[0].entrantId).toBe(sim.championId);
    expect(table.rows[1].entrantId).toBe(sim.runnerUpId);

    const byId = new Map(table.rows.map((r) => [r.entrantId, r]));
    for (const row of table.rows) {
      // Lost cells = losses; after the second loss every cell is empty.
      const lost = row.cells.filter((c) => c.outcome === "lost").length;
      expect(lost, row.entrantId).toBe(sim.losses.get(row.entrantId));
      const secondLoss = row.cells.findIndex((c, i) => c.outcome === "lost" && row.cells.slice(0, i).some((d) => d.outcome === "lost"));
      if (secondLoss >= 0) for (const c of row.cells.slice(secondLoss + 1)) expect(c.kind).toBe("absent");
      row.cells.forEach((c, i) => {
        if (c.kind !== "match") return;
        // The opponent's cell names this row back, with the other outcome.
        const opp = byId.get(c.opponentId!)!;
        expect(c.opponentPosition).toBe(opp.position);
        expect(opp.cells[i].opponentId).toBe(row.entrantId);
        expect(opp.cells[i].outcome).toBe(c.outcome === "won" ? "lost" : "won");
        expect(c.color === "white" ? opp.cells[i].color === "black" : opp.cells[i].color === "white").toBe(true);
        expect(formatKnockoutProgressCell(c, LABELS)).toBe(`${opp.position}${c.color === "white" ? "w" : "b"}${c.outcome === "won" ? "1" : "0"}`);
      });
      // Byes as "+".
      const byes = rounds.filter((r) => r.games.some((g) => g.a === row.entrantId && g.b === null)).length;
      expect(row.cells.filter((c) => c.kind === "bye").every((c) => formatKnockoutProgressCell(c, LABELS) === "+")).toBe(true);
      expect(row.cells.filter((c) => c.kind === "bye")).toHaveLength(byes);
    }
  });
});

describe("progress table of a double elimination, hand-built", () => {
  // 3 players: W-R1 p2-p3 (p1 bye); W-R2 p1-p2; L-R1 p3 waits (bye row);
  // L-R2 p3-p2; grand final p1-p2.
  const base = [
    round(1, "WINNER", 0, [game(1, "p1", null, ""), game(2, "p2", "p3", "WHITE_WIN")]),
    round(2, "WINNER", 1, [game(1, "p1", "p2", "WHITE_WIN")]),
    round(3, "LOSER", 0, [game(1, "p3", null, "")]),
    round(4, "LOSER", 1, [game(1, "p3", "p2", "BLACK_WIN")]),
    round(5, "GRAND_FINAL", 0, [game(1, "p1", "p2", "WHITE_WIN")]),
  ];
  const build = (rounds: KnockoutProgressRoundInput[], mode: KoGrandFinalMode = "SINGLE_FINAL") =>
    buildKnockoutProgressTable({ entrants: entrants(["p1", "p2", "p3"]), rounds, ranks: ranksOf(rounds, mode), team: false, doubleElimination: true });
  const text = (t: KnockoutProgressTable) => Object.fromEntries(t.rows.map((r) => [r.entrantId, r.cells.map((c) => formatKnockoutProgressCell(c, LABELS))]));

  it("3 players: byes in both brackets, the grand final; rows p1, p2, p3", () => {
    const t = build(base);
    expect(t.rows.map((r) => [r.entrantId, r.rank])).toEqual([
      ["p1", 1],
      ["p2", 2],
      ["p3", 3],
    ]);
    expect(text(t)).toEqual({
      p1: ["+", "2w1", "", "", "2w1"],
      p2: ["3w1", "1b0", "", "3b1", "1b0"],
      p3: ["2b0", "", "+", "2w0", ""],
    });
    expect(labelsOf(t)).toEqual([
      'rep:progressKoWinnerRound{"n":1}',
      'rep:progressKoWinnerRound{"n":2}',
      'rep:progressKoLoserRound{"n":1}',
      'rep:progressKoLoserRound{"n":2}',
      "ko:roundLabel.grandFinal",
    ]);
  });

  it("a forfeit in the loser bracket shows + / - without a colour", () => {
    const rounds = [...base.slice(0, 3), round(4, "LOSER", 1, [game(1, "p3", "p2", "BLACK_WIN_FORFEIT")])];
    const t = build(rounds);
    const p2 = t.rows.find((r) => r.entrantId === "p2")!;
    const p3 = t.rows.find((r) => r.entrantId === "p3")!;
    expect(formatKnockoutProgressCell(p2.cells[3], LABELS)).toBe(`${p3.position}+`);
    expect(formatKnockoutProgressCell(p3.cells[3], LABELS)).toBe(`${p2.position}-`);
    expect(p2.cells[3].color).toBeNull();
  });

  it("a drawn loser-bracket game with a blitz sub-round: one column, the tiebreak score after the game", () => {
    const rounds = [
      ...base.slice(0, 3),
      round(4, "LOSER", 1, [game(1, "p3", "p2", "DRAW")]),
      round(5, "LOSER", 1, [game(1, "p3", "p2", "BLACK_WIN", 1), game(1, "p2", "p3", "DRAW", 2)], { koTiebreakStage: "BLITZ", koParentRoundNumber: 4 }),
    ];
    const t = build(rounds);
    expect(t.columns.map((c) => c.roundNumbers)).toEqual([[1], [2], [3], [4, 5]]);
    const p2 = t.rows.find((r) => r.entrantId === "p2")!;
    const p3 = t.rows.find((r) => r.entrantId === "p3")!;
    expect(formatKnockoutProgressCell(p2.cells[3], LABELS)).toBe(`${p3.position}b½ TB 1½–½`);
    expect(p2.cells[3].outcome).toBe("won");
    expect(p3.cells[3].outcome).toBe("lost");
  });

  it("BRACKET_RESET: the reset column after the grand final; the loser-bracket champion wins both", () => {
    const rounds = [
      ...base.slice(0, 4),
      round(5, "GRAND_FINAL", 0, [game(1, "p1", "p2", "BLACK_WIN")]),
      round(6, "GRAND_FINAL_RESET", 0, [game(1, "p1", "p2", "BLACK_WIN")]),
    ];
    const t = build(rounds, "BRACKET_RESET");
    expect(t.rows.map((r) => r.entrantId)).toEqual(["p2", "p1", "p3"]);
    expect(labelsOf(t).slice(-2)).toEqual(["ko:roundLabel.grandFinal", "ko:roundLabel.grandFinalReset"]);
    expect(text(t).p1).toEqual(["+", "1w1", "", "", "1w0", "1w0"]);
  });

  it("an open grand final: both finalists share rank 1, the cell has no result and stays open", () => {
    const rounds = [...base.slice(0, 4), round(5, "GRAND_FINAL", 0, [game(1, "p1", "p2", "NOT_PLAYED")])];
    const t = build(rounds);
    expect(t.rows.map((r) => r.rank)).toEqual([1, 1, 3]);
    const p1 = t.rows.find((r) => r.entrantId === "p1")!;
    expect(p1.cells[4]).toMatchObject({ kind: "match", outcome: "open", games: 0 });
    expect(formatKnockoutProgressCell(p1.cells[4], LABELS)).toBe("2");
  });

  it("the double-elimination flag off: loser and grand-final rounds still make it double elimination", () => {
    const t = buildKnockoutProgressTable({ entrants: entrants(["p1", "p2", "p3"]), rounds: base, ranks: ranksOf(base), team: false });
    expect(t.doubleElimination).toBe(true);
    expect(labelsOf(t)[0]).toBe('rep:progressKoWinnerRound{"n":1}');
  });

  it("the winner-bracket depth counts from round 1's slots when koTotalRounds is unknown", () => {
    expect(build(base).winnerRounds).toBe(2);
  });
});

describe("column labels", () => {
  const col = (koBracketType: string | null, koRoundIndex: number | null) => ({ roundNumber: 1, roundNumbers: [1], koBracketType, koRoundIndex });
  const label = (c: ReturnType<typeof col>, doubleElimination: boolean, winnerRounds: number) =>
    knockoutProgressColumnLabel(c, { doubleElimination, winnerRounds }, { knockout: KO_T as never, reports: REP_T as never });

  it.each([
    [0, 1, "ko:roundLabel.final"],
    [0, 2, "ko:roundLabel.semiFinal"],
    [1, 2, "ko:roundLabel.final"],
    [0, 3, "ko:roundLabel.quarterFinal"],
    [0, 4, 'ko:roundLabel.roundOf{"n":16}'],
    [0, 6, 'ko:roundLabel.roundOf{"n":64}'],
  ])("single elimination: index %i of %i winner rounds is %s", (index, total, want) => {
    expect(label(col("WINNER", index), false, total)).toBe(want);
  });

  it("single elimination: a round without bracket type counts as the winner bracket", () => {
    expect(label(col(null, 1), false, 2)).toBe("ko:roundLabel.final");
  });

  it("double elimination: winner rounds are numbered, never named Final", () => {
    expect(label(col("WINNER", 2), true, 3)).toBe('rep:progressKoWinnerRound{"n":3}');
    expect(label(col(null, 0), true, 3)).toBe('rep:progressKoWinnerRound{"n":1}');
  });

  it.each([
    ["LOSER", 4, 'rep:progressKoLoserRound{"n":5}'],
    ["GRAND_FINAL", 0, "ko:roundLabel.grandFinal"],
    ["GRAND_FINAL_RESET", 0, "ko:roundLabel.grandFinalReset"],
    ["THIRD_PLACE", 0, "ko:roundLabel.thirdPlace"],
    ["PLACEMENT", 1, 'ko:roundLabel.placementRound{"n":2}'],
  ])("%s index %i → %s", (type, index, want) => {
    expect(label(col(type, index), true, 3)).toBe(want);
  });

  it("a loser round without index is the first", () => {
    expect(label(col("LOSER", null), true, 3)).toBe('rep:progressKoLoserRound{"n":1}');
  });
});
