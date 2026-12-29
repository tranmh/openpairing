/**
 * A level team knockout match (D3.5): the Berlin count, the chain
 * aggregation, the "neither team played" rule and the tiebreak team matches,
 * from the arbiter's point of view. Expected values by hand from DSB TO H-4.8
 * ("1. Brett = 4 Punkte, 2. Brett = 3 Punkte, 3. Brett = 2 Punkte, 4. Brett =
 * 1 Punkt"; a draw shares the board's points, as the FIDE WWTC 2021 Berlin
 * System says: "In case of drawn games, the points are shared").
 */
import { describe, expect, it } from "vitest";
import {
  aggregateTeamAcrossTiebreakChain,
  berlinCount,
  teamTiebreakGames,
  teamUnplayedTiedSlots,
  type BerlinMatch,
} from "@/lib/knockout/team-tiebreak";
import { buildBracketRanking, teamBracketRounds } from "@/lib/knockout/bracket-ranking";
import { ROUND_BACKUP_FIELDS, TEAM_PAIRING_BACKUP_FIELDS } from "@/lib/backup-fields";
import { ROUND_FIELDS, TEAM_PAIRING_FIELDS } from "@/lib/test-copy/copy-fields";

type B = "H" | "A" | "D" | "F" | "HF" | "AF" | "-";
const RESULT: Record<Exclude<B, "-">, [string, string]> = {
  // [result when white sits for home, result when white sits for away]
  H: ["WHITE_WIN", "BLACK_WIN"],
  A: ["BLACK_WIN", "WHITE_WIN"],
  D: ["DRAW", "DRAW"],
  F: ["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"],
  HF: ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"],
  AF: ["BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT"],
};

/** A team match `home`–`away` in slot 1, board b (1-based) from `boards[b-1]`; odd boards home White. */
function match(home: string, away: string, boards: B[], slot = 1, colorsAlternate = true): BerlinMatch {
  return {
    koBracketSlot: slot,
    homeTeamId: home,
    awayTeamId: away,
    boardPairings: boards.map((o, i) => {
      const whiteIsHome = colorsAlternate ? i % 2 === 0 : true;
      return {
        boardNumber: i + 1,
        result: o === "-" ? "NOT_PLAYED" : RESULT[o][whiteIsHome ? 0 : 1],
        blackPlayerId: "x",
        whiteIsHome,
      };
    }),
  };
}

// ─── Berlin count ────────────────────────────────────────

describe("berlinCount: 4 boards (DSB 4-3-2-1)", () => {
  it.each<[B[], number, number]>([
    [["H", "H", "H", "H"], 10, 0],
    [["A", "A", "A", "A"], 0, 10],
    [["H", "A", "H", "A"], 6, 4],
    [["A", "H", "A", "H"], 4, 6],
    [["H", "H", "A", "A"], 7, 3],
    [["A", "A", "H", "H"], 3, 7],
    [["H", "A", "A", "H"], 5, 5],
    [["A", "H", "H", "A"], 5, 5],
    [["D", "D", "D", "D"], 5, 5],
    [["H", "D", "D", "A"], 6.5, 3.5],
    [["D", "H", "A", "D"], 5.5, 4.5],
    [["D", "A", "H", "D"], 4.5, 5.5],
    [["H", "A", "D", "D"], 5.5, 4.5],
    [["D", "D", "H", "A"], 5.5, 4.5],
    [["H", "-", "-", "-"], 4, 0],
    [["F", "F", "F", "F"], 0, 0],
    [["HF", "A", "D", "D"], 5.5, 4.5],
    [["AF", "H", "H", "AF"], 5, 5],
  ])("%j → %d : %d", (boards, a, b) => {
    expect(berlinCount([match("T1", "T2", boards)], 1, "T1", 4)).toEqual({ a, b });
    // The same match seen from the other team: the numbers swap.
    expect(berlinCount([match("T1", "T2", boards)], 1, "T2", 4)).toEqual({ a: b, b: a });
  });

  it("the colours on the boards do not matter, only who won which board", () => {
    for (const boards of [["H", "A", "H", "A"], ["D", "H", "A", "D"]] as B[][]) {
      expect(berlinCount([match("T1", "T2", boards, 1, false)], 1, "T1", 4)).toEqual(
        berlinCount([match("T1", "T2", boards, 1, true)], 1, "T1", 4),
      );
    }
  });
});

describe("berlinCount: other board counts (board 1 = boardCount, the last board 1)", () => {
  it.each<[number, B[], number, number]>([
    [1, ["H"], 1, 0],
    [1, ["D"], 0.5, 0.5],
    [2, ["H", "A"], 2, 1],
    [2, ["A", "H"], 1, 2],
    [2, ["D", "D"], 1.5, 1.5],
    [3, ["H", "A", "D"], 3.5, 2.5],
    [3, ["A", "D", "H"], 2, 4],
    // 5-4-3-2-1: home boards 1, 3 + half of 5 → 5+3+0.5; away boards 2, 4 + half of 5 → 4+2+0.5.
    [5, ["H", "A", "H", "A", "D"], 8.5, 6.5],
    [6, ["H", "H", "A", "A", "A", "H"], 12, 9],
    [6, ["A", "H", "A", "H", "A", "H"], 9, 12],
    [8, ["H", "A", "H", "A", "H", "A", "H", "A"], 20, 16],
    [8, ["D", "D", "D", "D", "D", "D", "D", "D"], 18, 18],
    [10, ["H", "A", "H", "A", "H", "A", "H", "A", "H", "A"], 30, 25],
  ])("%i boards %j → %d : %d", (n, boards, a, b) => {
    expect(berlinCount([match("T1", "T2", boards)], 1, "T1", n)).toEqual({ a, b });
  });

  it("a board beyond the board count (a stored row of a larger lineup) still counts 1 point", () => {
    expect(berlinCount([match("T1", "T2", ["-", "-", "H"])], 1, "T1", 2)).toEqual({ a: 1, b: 0 });
  });
});

describe("berlinCount: several games and slots", () => {
  it("two games of one match: summed by team, the home side alternating", () => {
    const g1 = match("T1", "T2", ["H", "D"]); // T1 2 + 0.5, T2 0.5
    const g2 = match("T2", "T1", ["H", "D"]); // T2 2 + 0.5, T1 0.5
    expect(berlinCount([g1, g2], 1, "T1", 2)).toEqual({ a: 3, b: 3 });
  });

  it("only the asked slot counts; a bye row is skipped", () => {
    const other = match("T3", "T4", ["H", "H"], 2);
    const bye: BerlinMatch = { koBracketSlot: 1, homeTeamId: "T1", awayTeamId: null, boardPairings: [] };
    expect(berlinCount([match("T1", "T2", ["A", "H"]), other, bye], 1, "T1", 2)).toEqual({ a: 1, b: 2 });
  });

  it("a short side's empty board (no opponent, WHITE_WIN_FORFEIT) counts for the side that sat there", () => {
    const m: BerlinMatch = {
      koBracketSlot: 1,
      homeTeamId: "T1",
      awayTeamId: "T2",
      boardPairings: [
        { boardNumber: 1, result: "BLACK_WIN", blackPlayerId: "x", whiteIsHome: true },
        { boardNumber: 2, result: "WHITE_WIN_FORFEIT", blackPlayerId: null, whiteIsHome: true },
      ],
    };
    // T2 won board 1 (2 points), T1 got board 2 by forfeit (1 point).
    expect(berlinCount([m], 1, "T1", 2)).toEqual({ a: 1, b: 2 });
  });

  it("no match in the slot → 0 : 0", () => {
    expect(berlinCount([], 1, "T1", 4)).toEqual({ a: 0, b: 0 });
  });
});

// ─── Chain aggregation ───────────────────────────────────

const row = (home: string, away: string | null, hs: number, as: number, slot: number | null = 1, mn = 1) => ({
  koBracketSlot: slot,
  koMatchNumber: mn,
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
});

describe("aggregateTeamAcrossTiebreakChain", () => {
  it("anchored on the classical game 1: a tiebreak with home and away reversed is reattributed", () => {
    const out = aggregateTeamAcrossTiebreakChain([
      { teamPairings: [row("T1", "T4", 2, 2)] },
      { teamPairings: [row("T1", "T4", 1, 3, 1, 1), row("T4", "T1", 2, 2, 1, 2)] },
    ]);
    expect(out).toEqual([{ slotNumber: 1, homeTeamId: "T1", awayTeamId: "T4", homeScore: 5, awayScore: 7 }]);
  });

  it("the classical round's game 2 first in the rows: the anchor is still game 1", () => {
    const out = aggregateTeamAcrossTiebreakChain([
      { teamPairings: [row("T4", "T1", 1, 1, 1, 2), row("T1", "T4", 1, 1, 1, 1)] },
    ]);
    expect(out[0]).toMatchObject({ homeTeamId: "T1", awayTeamId: "T4", homeScore: 2, awayScore: 2 });
  });

  it("an Armageddon round: one board, its point added", () => {
    const out = aggregateTeamAcrossTiebreakChain([
      { teamPairings: [row("T1", "T4", 2, 2), row("T2", "T3", 3, 1, 2)] },
      { teamPairings: [row("T1", "T4", 0.5, 0.5)] },
    ]);
    expect(out).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T4", homeScore: 2.5, awayScore: 2.5 },
      { slotNumber: 2, homeTeamId: "T2", awayTeamId: "T3", homeScore: 3, awayScore: 1 },
    ]);
  });

  it("byes and slotless rows are skipped; a tiebreak slot unknown to the classical round is ignored", () => {
    const out = aggregateTeamAcrossTiebreakChain([
      { teamPairings: [row("T1", "T4", 1, 1), row("T2", null, 2, 0, 2), row("T5", "T6", 2, 0, null)] },
      { teamPairings: [row("T7", "T8", 2, 0, 9)] },
    ]);
    expect(out.map((m) => m.slotNumber)).toEqual([1]);
  });

  it("no rounds → nothing", () => {
    expect(aggregateTeamAcrossTiebreakChain([])).toEqual([]);
  });
});

// ─── Neither team played ─────────────────────────────────

const credit = (home: string, away: string, results: string[], hs = 0, as = 0, slot = 1) => ({
  koBracketSlot: slot,
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
  boardPairings: results.map((r, i) => ({ result: r, blackPlayerId: "x", whiteIsHome: i % 2 === 0 })),
});

describe("teamUnplayedTiedSlots", () => {
  it.each<[string, ReturnType<typeof credit>[], number[]]>([
    ["every board a double forfeit", [credit("T1", "T2", ["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"])], [1]],
    ["0–0 without boards", [credit("T1", "T2", [])], [1]],
    ["one board drawn", [credit("T1", "T2", ["DRAW", "DOUBLE_FORFEIT"], 0.5, 0.5)], []],
    ["one forfeit each way (both teams came to one board)", [credit("T1", "T2", ["WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"], 1, 1)], []],
    ["two games, one played", [credit("T1", "T2", ["DOUBLE_FORFEIT"]), credit("T2", "T1", ["DRAW"], 0.5, 0.5)], []],
    ["two games, neither played", [credit("T1", "T2", ["DOUBLE_FORFEIT"]), credit("T2", "T1", ["DOUBLE_FORFEIT"])], [1]],
  ])("%s → %j", (_label, matches, expected) => {
    expect([...teamUnplayedTiedSlots([1], matches)]).toEqual(expected);
  });

  it("only the level slots asked about", () => {
    const m = [credit("T1", "T2", ["DOUBLE_FORFEIT"]), credit("T3", "T4", ["DOUBLE_FORFEIT"], 0, 0, 2)];
    expect([...teamUnplayedTiedSlots([2], m)]).toEqual([2]);
    expect([...teamUnplayedTiedSlots([], m)]).toEqual([]);
  });

  it("a slot without a match (a bye) is never unplayed", () => {
    expect([...teamUnplayedTiedSlots([1], [])]).toEqual([]);
  });
});

// ─── Tiebreak team matches ───────────────────────────────

describe("teamTiebreakGames", () => {
  const tied = [
    { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T8" },
    { slotNumber: 3, homeTeamId: "T3", awayTeamId: "T6" },
  ];
  it.each(["RAPID", "BLITZ"] as const)("%s: two matches per level slot, every board, home and away reversed", (stage) => {
    expect(teamTiebreakGames(tied, stage)).toEqual([
      { slotNumber: 1, matchNumber: 1, homeTeamId: "T1", awayTeamId: "T8", boards: null },
      { slotNumber: 1, matchNumber: 2, homeTeamId: "T8", awayTeamId: "T1", boards: null },
      { slotNumber: 3, matchNumber: 1, homeTeamId: "T3", awayTeamId: "T6", boards: null },
      { slotNumber: 3, matchNumber: 2, homeTeamId: "T6", awayTeamId: "T3", boards: null },
    ]);
  });
  it("ARMAGEDDON: one game per slot on board 1, the first-named team home with White", () => {
    const one = { boardCount: 1, colorForHome: "WHITE", allBoardsSameColor: false };
    expect(teamTiebreakGames(tied, "ARMAGEDDON")).toEqual([
      { slotNumber: 1, matchNumber: 1, homeTeamId: "T1", awayTeamId: "T8", boards: one },
      { slotNumber: 3, matchNumber: 1, homeTeamId: "T3", awayTeamId: "T6", boards: one },
    ]);
  });
  it("no level match → no game", () => {
    expect(teamTiebreakGames([], "BLITZ")).toEqual([]);
  });
});

// ─── Ranking with team tiebreak chains ───────────────────

type TP = ReturnType<typeof row> & { boardPairings: { result: string }[] };
const tp = (home: string, away: string | null, hs: number, as: number, slot: number, mn = 1): TP => ({
  ...row(home, away, hs, as, slot, mn),
  boardPairings: [],
});
const round = (n: number, type: string, index: number, teamPairings: TP[], stage: string | null = null, parent: number | null = null) => ({
  roundNumber: n,
  koBracketType: type,
  koRoundIndex: index,
  koTiebreakStage: stage,
  koParentRoundNumber: parent,
  koManualResolutions: null as unknown,
  teamPairings,
});

describe("the bracket ranking reads team tiebreak chains and the third-place match", () => {
  const rank = (rounds: ReturnType<typeof round>[]) =>
    new Map(
      buildBracketRanking({
        rounds: teamBracketRounds(rounds as never),
        koTotalRounds: 2,
        doubleElimination: false,
        grandFinalMode: null,
      }).map((e) => [e.playerId, e.rank]),
    );

  it("a semi-final decided by a drawn Armageddon: the away team goes through (draw odds)", () => {
    const r = rank([
      round(1, "WINNER", 0, [tp("T1", "T4", 1, 1, 1), tp("T2", "T3", 2, 0, 2)]),
      round(2, "WINNER", 0, [tp("T1", "T4", 0.5, 0.5, 1)], "ARMAGEDDON", 1),
      round(3, "WINNER", 1, [tp("T4", "T2", 2, 0, 1)]),
      round(4, "THIRD_PLACE", 0, [tp("T1", "T3", 2, 0, 1)]),
    ]);
    expect(Object.fromEntries(r)).toEqual({ T4: 1, T2: 2, T1: 3, T3: 4 });
  });

  it("a level third-place match broken by its blitz: blitz winner 3rd", () => {
    const r = rank([
      round(1, "WINNER", 0, [tp("T1", "T4", 2, 0, 1), tp("T2", "T3", 2, 0, 2)]),
      round(2, "WINNER", 1, [tp("T1", "T2", 2, 0, 1)]),
      round(3, "THIRD_PLACE", 0, [tp("T4", "T3", 1, 1, 1)]),
      round(4, "THIRD_PLACE", 0, [tp("T4", "T3", 1, 1, 1, 1), tp("T3", "T4", 1.5, 0.5, 1, 2)], "BLITZ", 3),
    ]);
    expect(Object.fromEntries(r)).toEqual({ T1: 1, T2: 2, T3: 3, T4: 4 });
  });

  it("a level third-place match not yet broken: both share 3rd", () => {
    const r = rank([
      round(1, "WINNER", 0, [tp("T1", "T4", 2, 0, 1), tp("T2", "T3", 2, 0, 2)]),
      round(2, "WINNER", 1, [tp("T1", "T2", 2, 0, 1)]),
      round(3, "THIRD_PLACE", 0, [tp("T4", "T3", 1, 1, 1)]),
    ]);
    expect(r.get("T3")).toBe(3);
    expect(r.get("T4")).toBe(3);
  });

  it("a level third-place match picked by the arbiter: the pick is 3rd", () => {
    const third = round(3, "THIRD_PLACE", 0, [tp("T4", "T3", 1, 1, 1)]);
    third.koManualResolutions = [{ slotNumber: 1, winnerId: "T3" }];
    const r = rank([
      round(1, "WINNER", 0, [tp("T1", "T4", 2, 0, 1), tp("T2", "T3", 2, 0, 2)]),
      round(2, "WINNER", 1, [tp("T1", "T2", 2, 0, 1)]),
      third,
    ]);
    expect(r.get("T3")).toBe(3);
    expect(r.get("T4")).toBe(4);
  });
});

// ─── Backup and test copy carry the chain ────────────────

describe("backup and test copy keep a team knockout's tiebreak chain and third-place match", () => {
  it.each(["koBracketType", "koRoundIndex", "koTiebreakStage", "koParentRoundNumber"])(
    "Round.%s is carried by the backup and copied by a test copy",
    (column) => {
      expect(ROUND_BACKUP_FIELDS[column]).toEqual({ kind: "carry" });
      expect((ROUND_FIELDS as Record<string, unknown>)[column]).toEqual({ kind: "copy" });
    },
  );
  it("the arbiter's picks (koManualResolutions) are re-keyed, not dropped", () => {
    expect(ROUND_BACKUP_FIELDS.koManualResolutions).toEqual(expect.objectContaining({ kind: "ref" }));
    expect((ROUND_FIELDS as Record<string, unknown>).koManualResolutions).toEqual({ kind: "remapResolutions" });
  });
  it.each(["koBracketSlot", "koMatchNumber"])("TeamPairing.%s is carried and copied", (column) => {
    expect(TEAM_PAIRING_BACKUP_FIELDS[column]).toEqual({ kind: "carry" });
    expect((TEAM_PAIRING_FIELDS as Record<string, unknown>)[column]).toEqual({ kind: "copy" });
  });
});
