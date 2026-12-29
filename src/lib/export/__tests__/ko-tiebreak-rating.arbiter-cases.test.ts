/**
 * Knockout tiebreak games (rapid / blitz / Armageddon sub-rounds, D3.5) are
 * not rated with the tournament's games — for individual knockouts and for
 * team knockouts (the boards of a team tiebreak match) alike: the DWZ export
 * (`dwzRatedGames`, Wertungsordnung 4.2.2 / 4.2.4.4 as cited in
 * tiebreak/calculator.ts, from memory, unverified) and the FIDE rating report
 * (`buildRatingReportData`; FIDE rates rapid and blitz in their own lists —
 * from memory, unverified).
 *
 * Expected by hand: a team semi-final A–D on 2 boards drawn 1–1 (board 1
 * A1–D1 ½, board 2 D2–A2 ½), a BLITZ sub-round of two matches (4 boards), an
 * Armageddon (1 board). Rated: only the 2 classical boards; per player one
 * classical game.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { dwzRatedGames, type DwzRatedRound } from "@/lib/dwz/rated-games";
import { buildRatingReportData, type ExcelReportRoundInput } from "../excel-reports";

const board = (white: string, black: string, result: GameResult) => ({ whitePlayerId: white, blackPlayerId: black, result });

const CLASSICAL = [board("A1", "D1", "DRAW"), board("D2", "A2", "DRAW")];
const BLITZ_1 = [board("A1", "D1", "WHITE_WIN"), board("D2", "A2", "WHITE_WIN")];
const BLITZ_2 = [board("D1", "A1", "DRAW"), board("A2", "D2", "DRAW")];
const ARMAGEDDON = [board("A1", "D1", "DRAW")];

describe("DWZ rated games of a team knockout with tiebreak sub-rounds", () => {
  const rounds: DwzRatedRound[] = [
    { roundNumber: 1, koTiebreakStage: null, pairings: [], teamPairings: [{ boardPairings: CLASSICAL }] },
    { roundNumber: 2, koTiebreakStage: "BLITZ", pairings: [], teamPairings: [{ boardPairings: BLITZ_1 }, { boardPairings: BLITZ_2 }] },
    { roundNumber: 3, koTiebreakStage: "ARMAGEDDON", pairings: [], teamPairings: [{ boardPairings: ARMAGEDDON }] },
  ];

  it("only the classical boards are rated (2 of 7)", () => {
    expect(dwzRatedGames(rounds)).toEqual([
      { round: 1, whitePlayerId: "A1", blackPlayerId: "D1", result: "DRAW" },
      { round: 1, whitePlayerId: "D2", blackPlayerId: "A2", result: "DRAW" },
    ]);
  });

  it("a RAPID sub-round is left out too", () => {
    expect(
      dwzRatedGames([
        { roundNumber: 4, koTiebreakStage: "RAPID", pairings: [], teamPairings: [{ boardPairings: CLASSICAL }] },
      ]),
    ).toEqual([]);
  });

  it("the individual twin: an Armageddon game is left out, the classical game stays", () => {
    expect(
      dwzRatedGames([
        { roundNumber: 1, koTiebreakStage: null, pairings: [board("p1", "p2", "DRAW")], teamPairings: [] },
        { roundNumber: 2, koTiebreakStage: "ARMAGEDDON", pairings: [board("p1", "p2", "DRAW")], teamPairings: [] },
      ]).map((g) => g.round),
    ).toEqual([1]);
  });
});

// ─── FIDE rating report ──────────────────────────────────

type Round = ExcelReportRoundInput;

const teamRound = (roundNumber: number, koTiebreakStage: string | null, matches: ReturnType<typeof board>[][]): Round => ({
  roundNumber,
  status: "COMPLETED",
  koTiebreakStage,
  pairings: [],
  teamPairings: matches.map((boardPairings) => ({
    homeTeam: { id: "A" },
    awayTeam: { id: "D" },
    homeScore: 0,
    awayScore: 0,
    boardPairings,
  })),
});

const player = (id: string, rating: number) => ({
  id,
  name: id,
  fideId: `9${id}`,
  federation: "GER",
  ratingInternational: rating,
  ratingInternationalAtStart: null,
  kFactor: 20,
  active: true,
});

function report(type: string, roundsList: Round[], players = ["A1", "A2", "D1", "D2"].map((id) => player(id, 2000))) {
  return buildRatingReportData({
    type,
    name: "Cup",
    federation: "GER",
    location: null,
    dateFrom: null,
    dateTo: null,
    timeControl: null,
    timeControlType: null,
    players: players as never,
    roundsList,
  } as never);
}

describe("FIDE rating report of a team knockout with tiebreak sub-rounds", () => {
  const rounds = [
    teamRound(1, null, [CLASSICAL]),
    teamRound(2, "BLITZ", [BLITZ_1, BLITZ_2]),
    teamRound(3, "ARMAGEDDON", [ARMAGEDDON]),
  ];

  it("each player has his one classical game, not the tiebreak games", () => {
    const r = report("KNOCKOUT_TEAM", rounds);
    expect(r.players.map((p) => [p.playerId, p.games.map((g) => g.roundNumber)])).toEqual([
      ["A1", [1]],
      ["A2", [1]],
      ["D1", [1]],
      ["D2", [1]],
    ]);
  });

  it("equal ratings and a draw: ΔR 0 for everyone (the blitz wins of A1 / D2 do not count)", () => {
    expect(report("KNOCKOUT_TEAM", rounds).players.map((p) => p.delta)).toEqual([0, 0, 0, 0]);
  });

  it("a tiebreak round only: nobody has a rated game", () => {
    const r = report("KNOCKOUT_TEAM", [teamRound(2, "BLITZ", [BLITZ_1])]);
    expect(r.players.every((p) => p.games.length === 0)).toBe(true);
  });

  it("the individual twin: the Armageddon game of a KNOCKOUT is left out", () => {
    const individual = (roundNumber: number, koTiebreakStage: string | null, result: GameResult): Round => ({
      roundNumber,
      status: "COMPLETED",
      koTiebreakStage,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", whitePlayer: { id: "p1" }, blackPlayer: { id: "p2" }, result }],
      teamPairings: [],
    });
    const r = report("KNOCKOUT", [individual(1, null, "DRAW"), individual(2, "ARMAGEDDON", "BLACK_WIN")], [player("p1", 2000), player("p2", 2000)]);
    expect(r.players.map((p) => [p.playerId, p.games.length, p.w])).toEqual([
      ["p1", 1, 0.5],
      ["p2", 1, 0.5],
    ]);
  });

  it("a round without the field (rounds from elsewhere) counts as classical", () => {
    const { koTiebreakStage: _drop, ...plain } = teamRound(1, null, [CLASSICAL]);
    expect(report("KNOCKOUT_TEAM", [plain]).players.map((p) => p.games.length)).toEqual([1, 1, 1, 1]);
  });
});
