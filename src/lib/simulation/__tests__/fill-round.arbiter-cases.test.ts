/**
 * Arbiter cases for turning a round's rows into the input of the random
 * fill (src/lib/simulation/fill-round.ts): which rating a player plays with,
 * which games form one knockout match and which side is side A, and that
 * byes and team byes are never filled. End to end: a knockout round filled
 * with `avoidTies` never leaves a level match by the score the advancement
 * reads.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import {
  individualRandomGames,
  isBracketRound,
  simulationRating,
  teamRandomGames,
  type IndividualGameRow,
  type RatedPlayer,
  type TeamMatchRow,
} from "../fill-round";
import { fillRandomResults, matchScores } from "../random-results";

const rated = (national: number, international = 0, nationalAtStart: number | null = null, internationalAtStart: number | null = null): RatedPlayer => ({
  ratingNational: national,
  ratingInternational: international,
  ratingNationalAtStart: nationalAtStart,
  ratingInternationalAtStart: internationalAtStart,
});

function g(over: Partial<IndividualGameRow> & { id: string }): IndividualGameRow {
  return {
    boardNumber: 1,
    result: "NOT_PLAYED",
    koBracketSlot: null,
    koMatchNumber: null,
    whitePlayerId: "w",
    blackPlayerId: "b",
    whitePlayer: rated(2000),
    blackPlayer: rated(2000),
    ...over,
  };
}

// ─── simulationRating ────────────────────────────────────────────────────────

describe("simulationRating", () => {
  it.each([
    ["no player (bye)", undefined, 0],
    ["null player", null, 0],
    ["national only, no snapshot", rated(1650), 1650],
    ["international only, no snapshot", rated(0, 2100), 2100],
    ["both current, no snapshot → the higher", rated(1800, 1750), 1800],
    ["snapshot taken: start ratings, not the current ones", rated(1900, 2000, 1700, 1720), 1720],
    ["national snapshot only: international current fills in", rated(1900, 1950, 1700, null), 1950],
    ["unrated at the start stays unrated though rated now", rated(1600, 0, 0, 0), 0],
    ["entirely unrated", rated(0, 0), 0],
  ] as const)("%s → %i", (_label, player, expected) => {
    expect(simulationRating(player as RatedPlayer | null | undefined)).toBe(expected);
  });
});

// ─── isBracketRound (the round's own system decides) ─────────────────────────

describe("isBracketRound", () => {
  const none = { pairingSystem: null, koRoundIndex: null, koTiebreakStage: null, koBracketType: null, wamPhase: null };

  it.each([
    ["round index 0 counts (first bracket round)", { ...none, koRoundIndex: 0 }, "SWISS", true],
    ["third-place round", { ...none, koBracketType: "THIRD_PLACE" }, "SWISS", true],
    ["loser bracket", { ...none, koBracketType: "LOSER" }, "ROUND_ROBIN", true],
    ["blitz tiebreak sub-round", { ...none, koTiebreakStage: "BLITZ" as const }, "SWISS", true],
    ["WAM group round", { ...none, wamPhase: "GROUP" }, "WAM", false],
    ["WAM knockout phase of a WAM tournament", { ...none, wamPhase: "KO" }, "WAM", true],
    ["stage system KNOCKOUT behind a Swiss type", { ...none, stagePairingSystem: "KNOCKOUT" }, "SWISS", true],
    ["round's own SWISS beats the stage's KNOCKOUT", { ...none, pairingSystem: "SWISS", stagePairingSystem: "KNOCKOUT" }, "KNOCKOUT", false],
    ["KNOCKOUT_TEAM stamped on the round", { ...none, pairingSystem: "KNOCKOUT_TEAM" }, "SWISS_TEAM", true],
    ["RR_TEAM type, nothing stamped", none, "RR_TEAM", false],
    ["unknown type, nothing stamped", none, "NOT_A_TYPE", false],
  ] as const)("%s → %s", (_label, round, type, expected) => {
    expect(isBracketRound(round, type)).toBe(expected);
  });
});

// ─── individualRandomGames ───────────────────────────────────────────────────

describe("individualRandomGames", () => {
  it("games are listed by board, then game number, then id — whatever order the database gave", () => {
    const rows = [
      g({ id: "z", boardNumber: 2 }),
      g({ id: "b", boardNumber: 1, koMatchNumber: 2 }),
      g({ id: "a", boardNumber: 1, koMatchNumber: 1 }),
      g({ id: "y", boardNumber: 2 }),
    ];
    expect(individualRandomGames(rows, false).map((x) => x.id)).toEqual(["a", "b", "y", "z"]);
  });

  it("a Swiss round: no match keys, ratings per side, the bye row not fillable", () => {
    const games = individualRandomGames(
      [
        g({ id: "1", whitePlayer: rated(2100), blackPlayer: rated(1900) }),
        g({ id: "bye", boardNumber: 2, blackPlayerId: null, blackPlayer: null, result: "BYE", whitePlayer: rated(1500) }),
      ],
      false,
    );
    expect(games[0]).toEqual({ id: "1", whiteRating: 2100, blackRating: 1900, result: "NOT_PLAYED", hasBlack: true });
    expect(games[1]).toMatchObject({ id: "bye", whiteRating: 1500, blackRating: 0, hasBlack: false });
    expect(games.every((x) => x.match === undefined)).toBe(true);
  });

  it("a knockout match of three games (colours alternate): side A = game 1's white, A is white again in game 3", () => {
    const games = individualRandomGames(
      [
        g({ id: "g3", koBracketSlot: 4, koMatchNumber: 3, whitePlayerId: "A", blackPlayerId: "B" }),
        g({ id: "g1", koBracketSlot: 4, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
        g({ id: "g2", koBracketSlot: 4, koMatchNumber: 2, whitePlayerId: "B", blackPlayerId: "A" }),
      ],
      true,
    );
    expect(games.map((x) => [x.id, x.match])).toEqual([
      ["g1", { key: "slot:4", aIsWhite: true }],
      ["g2", { key: "slot:4", aIsWhite: false }],
      ["g3", { key: "slot:4", aIsWhite: true }],
    ]);
  });

  it("no bracket slot: the board number is the match key", () => {
    const games = individualRandomGames([g({ id: "x", boardNumber: 7 })], true);
    expect(games[0].match).toEqual({ key: "slot:7", aIsWhite: true });
  });

  it("game number missing (single-game match) counts as game 1", () => {
    const games = individualRandomGames(
      [g({ id: "x", koBracketSlot: 1, koMatchNumber: null, whitePlayerId: "A", blackPlayerId: "B" })],
      true,
    );
    expect(games[0].match).toEqual({ key: "slot:1", aIsWhite: true });
  });

  it("two matches of a round are keyed apart by their slots", () => {
    const games = individualRandomGames(
      [
        g({ id: "m1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }),
        g({ id: "m2", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "C", blackPlayerId: "D" }),
      ],
      true,
    );
    expect(games.map((x) => x.match?.key)).toEqual(["slot:1", "slot:2"]);
  });

  it("a bracket bye (no opponent) is part of its slot but never filled", () => {
    const games = individualRandomGames(
      [g({ id: "bye", koBracketSlot: 3, koMatchNumber: 1, blackPlayerId: null, blackPlayer: null, result: "BYE" })],
      true,
    );
    expect(games[0]).toMatchObject({ hasBlack: false, match: { key: "slot:3", aIsWhite: true } });
    expect(fillRandomResults(games, { seed: 1, avoidTies: true })).toEqual([]);
  });

  it("an empty round gives no games", () => {
    expect(individualRandomGames([], true)).toEqual([]);
  });

  it("end to end: a 16-player knockout round of two-game matches is never level after the fill", () => {
    const rows: IndividualGameRow[] = [];
    for (let slot = 1; slot <= 8; slot++) {
      const a = `p${slot}a`;
      const b = `p${slot}b`;
      rows.push(g({ id: `s${slot}g1`, boardNumber: slot, koBracketSlot: slot, koMatchNumber: 1, whitePlayerId: a, blackPlayerId: b, whitePlayer: rated(1500 + slot * 50), blackPlayer: rated(2000) }));
      rows.push(g({ id: `s${slot}g2`, boardNumber: slot, koBracketSlot: slot, koMatchNumber: 2, whitePlayerId: b, blackPlayerId: a, whitePlayer: rated(2000), blackPlayer: rated(1500 + slot * 50) }));
    }
    for (let seed = 0; seed < 25; seed++) {
      const games = individualRandomGames(rows, true);
      const writes = fillRandomResults(games, { seed, drawRate: 0.5, avoidTies: true });
      expect(writes).toHaveLength(16);
      // Score each slot from the rows by player id, independently of aIsWhite.
      const result = new Map(writes.map((w) => [w.id, w.result]));
      for (let slot = 1; slot <= 8; slot++) {
        const a = `p${slot}a`;
        let pa = 0;
        let pb = 0;
        for (const row of rows.filter((r) => r.koBracketSlot === slot)) {
          const r = result.get(row.id)! as GameResult;
          const white = r === "WHITE_WIN" ? 1 : r === "DRAW" ? 0.5 : 0;
          const black = 1 - white;
          if (row.whitePlayerId === a) {
            pa += white;
            pb += black;
          } else {
            pa += black;
            pb += white;
          }
        }
        expect(pa).not.toBe(pb);
      }
    }
  });
});

// ─── teamRandomGames ─────────────────────────────────────────────────────────

function board(id: string, n: number, white: string, black: string | null, over: Partial<TeamMatchRow["boardPairings"][number]> = {}) {
  return {
    id,
    boardNumber: n,
    result: "NOT_PLAYED" as GameResult,
    whitePlayerId: white,
    blackPlayerId: black,
    whitePlayer: rated(2000),
    blackPlayer: black ? rated(2000) : null,
    ...over,
  };
}

const roster = (ids: string[]) => ({ members: ids.map((playerId) => ({ playerId })) });

function teamMatch(over: Partial<TeamMatchRow> & { id: string }): TeamMatchRow {
  return {
    koBracketSlot: null,
    koMatchNumber: null,
    homeTeamId: "H",
    awayTeamId: "A",
    homeTeam: roster(["h1", "h2", "h3", "h4"]),
    awayTeam: roster(["a1", "a2", "a3", "a4"]),
    boardPairings: [],
    ...over,
  };
}

describe("teamRandomGames", () => {
  it("a Swiss team round: one game per board, no match keys", () => {
    const games = teamRandomGames(
      [teamMatch({ id: "tp", boardPairings: [board("b2", 2, "a2", "h2"), board("b1", 1, "h1", "a1")] })],
      false,
    );
    expect(games.map((x) => x.id)).toEqual(["b1", "b2"]);
    expect(games.every((x) => x.match === undefined)).toBe(true);
  });

  it("a team bye (no away team) is never a match, even in a bracket", () => {
    const games = teamRandomGames(
      [teamMatch({ id: "bye", awayTeamId: null, awayTeam: null, koBracketSlot: 2, boardPairings: [board("b1", 1, "h1", null, { result: "WHITE_WIN_FORFEIT" })] })],
      true,
    );
    expect(games[0].match).toBeUndefined();
    expect(games[0].hasBlack).toBe(false);
  });

  it("a knockout team match: home players white on boards 1 and 3 → side A white there", () => {
    const games = teamRandomGames(
      [
        teamMatch({
          id: "tp",
          koBracketSlot: 1,
          koMatchNumber: 1,
          boardPairings: [board("b1", 1, "h1", "a1"), board("b2", 2, "a2", "h2"), board("b3", 3, "h3", "a3"), board("b4", 4, "a4", "h4")],
        }),
      ],
      true,
    );
    expect(games.map((x) => x.match)).toEqual([
      { key: "slot:1", aIsWhite: true },
      { key: "slot:1", aIsWhite: false },
      { key: "slot:1", aIsWhite: true },
      { key: "slot:1", aIsWhite: false },
    ]);
  });

  it("the recorded side (whiteIsHome) wins over the rosters (a player moved teams later)", () => {
    const games = teamRandomGames(
      [teamMatch({ id: "tp", koBracketSlot: 1, koMatchNumber: 1, boardPairings: [board("b1", 1, "h1", "a1", { whiteIsHome: false })] })],
      true,
    );
    expect(games[0].match).toEqual({ key: "slot:1", aIsWhite: false });
  });

  it("second leg with home and away swapped: side A stays the home team of leg 1", () => {
    const leg1 = teamMatch({ id: "L1", koBracketSlot: 5, koMatchNumber: 1, boardPairings: [board("l1b1", 1, "h1", "a1")] });
    const leg2 = teamMatch({
      id: "L2",
      koBracketSlot: 5,
      koMatchNumber: 2,
      homeTeamId: "A",
      awayTeamId: "H",
      homeTeam: roster(["a1", "a2", "a3", "a4"]),
      awayTeam: roster(["h1", "h2", "h3", "h4"]),
      // A's player has white at home on board 1 of leg 2.
      boardPairings: [board("l2b1", 1, "a1", "h1")],
    });
    const games = teamRandomGames([leg2, leg1], true);
    expect(games.map((x) => [x.id, x.match])).toEqual([
      ["l1b1", { key: "slot:5", aIsWhite: true }],
      ["l2b1", { key: "slot:5", aIsWhite: false }],
    ]);
  });

  it("no bracket slot: each team pairing is its own match", () => {
    const games = teamRandomGames(
      [
        teamMatch({ id: "x", boardPairings: [board("x1", 1, "h1", "a1")] }),
        teamMatch({ id: "y", boardPairings: [board("y1", 1, "h1", "a1")] }),
      ],
      true,
    );
    expect(games.map((x) => x.match?.key)).toEqual(["tp:x", "tp:y"]);
  });

  it("a board the short team cannot staff (no black) is kept with its forfeit result and not refilled", () => {
    const games = teamRandomGames(
      [
        teamMatch({
          id: "tp",
          koBracketSlot: 1,
          koMatchNumber: 1,
          awayTeam: roster(["a1", "a2", "a3"]),
          boardPairings: [board("b1", 1, "h1", "a1"), board("b2", 2, "a2", "h2"), board("b3", 3, "h3", "a3"), board("b4", 4, "h4", null, { result: "WHITE_WIN_FORFEIT" })],
        }),
      ],
      true,
    );
    const writes = fillRandomResults(games, { seed: 1, avoidTies: true });
    expect(writes.map((w) => w.id)).toEqual(["b1", "b2", "b3"]);
  });

  it("end to end: team knockout matches (one with a short side) never end level by the stored match score", () => {
    const m1 = teamMatch({
      id: "m1",
      koBracketSlot: 1,
      koMatchNumber: 1,
      boardPairings: [board("m1b1", 1, "h1", "a1"), board("m1b2", 2, "a2", "h2"), board("m1b3", 3, "h3", "a3"), board("m1b4", 4, "a4", "h4")],
    });
    const m2 = teamMatch({
      id: "m2",
      koBracketSlot: 2,
      koMatchNumber: 1,
      homeTeamId: "C",
      awayTeamId: "D",
      homeTeam: roster(["c1", "c2", "c3"]),
      awayTeam: roster(["d1", "d2", "d3", "d4"]),
      // C is short on board 4: D's player is white there and wins by forfeit.
      boardPairings: [board("m2b1", 1, "c1", "d1"), board("m2b2", 2, "d2", "c2"), board("m2b3", 3, "c3", "d3"), board("m2b4", 4, "d4", null, { result: "WHITE_WIN_FORFEIT" })],
    });
    for (let seed = 0; seed < 40; seed++) {
      const games = teamRandomGames([m1, m2], true);
      const writes = new Map(fillRandomResults(games, { seed, drawRate: 0.6, avoidTies: true }).map((w) => [w.id, w.result]));
      for (const m of [m1, m2]) {
        const boards = m.boardPairings.map((b) => ({ ...b, result: writes.get(b.id) ?? b.result }));
        const home = new Set(m.homeTeam.members.map((x) => x.playerId));
        const away = new Set(m.awayTeam!.members.map((x) => x.playerId));
        const s = calculateTeamMatchScore(boards, home, away);
        expect(s.homeScore).not.toBe(s.awayScore);
        const sim = matchScores(games.map((x) => ({ ...x, result: writes.get(x.id) ?? x.result }))).get(`slot:${m.koBracketSlot}`)!;
        expect([sim.a, sim.b]).toEqual([s.homeScore, s.awayScore]);
      }
    }
  });
});
