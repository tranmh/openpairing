// src/app/api/tournaments/[id]/export/__tests__/helpers/parity-fixtures.ts
//
// A fixture for the HTML ↔ Excel parity test that exposes what the small
// characterization fixture (`buildFixture` in src/test/report-page-harness.tsx)
// cannot: a title-norm achiever (so the norm list, IT1 and IT3 have rows), a
// withdrawn player who played five games, a late entrant who joins in round 7,
// forfeit wins and losses, a double forfeit, a forfeit draw, a full bye, a
// half-point and a zero-point bye in the unplayed last round, an unrated
// player, and — for KNOCKOUT — tiebreak games (rapid, armageddon) of a tied
// match. Same row shapes as the harness fixture, so the harness fake db and
// calculator stand-ins serve it unchanged.

import { buildFixture, type Fixture, type TournamentTypeName } from "@/test/report-page-harness";

type Row = Record<string, unknown>;

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function player(n: number, name: string, over: Partial<Row>): Row {
  return {
    id: `p${n}`,
    tournamentId: "t1",
    name,
    title: null,
    ratingNational: 0,
    ratingInternational: 0,
    ratingInternationalAtStart: null,
    dwzIndex: null,
    fideId: null,
    nationalId: null,
    federation: "GER",
    club: null,
    clubNumber: null,
    klassenstufe: null,
    sex: "m",
    active: true,
    birthDate: null,
    startingRank: n,
    kFactor: 20,
    group: n % 2 === 1 ? "A" : "B",
    pointsAdd: null,
    ...over,
  };
}

type Game = [white: number, black: number | null, result: string];

/**
 * Rounds 1–7 are COMPLETED, round 8 is PAIRED. p10 withdraws after round 5
 * (its opponent of round 6, p9, gets a full bye); p11 enters in round 7.
 * p1 meets p2, p10, p3, p4, p5, p6 and p7 and scores 6.5/7: an IM norm.
 */
const GAMES: Game[][] = [
  [[1, 2, "WHITE_WIN"], [3, 4, "DRAW"], [5, 6, "WHITE_WIN_FORFEIT"], [7, 8, "BLACK_WIN"], [9, 10, "BLACK_WIN"]],
  [[10, 1, "BLACK_WIN"], [2, 3, "DRAW"], [4, 5, "WHITE_WIN"], [6, 7, "DRAW"], [8, 9, "BLACK_WIN_FORFEIT"]],
  [[1, 3, "WHITE_WIN"], [2, 4, "WHITE_WIN"], [5, 7, "DRAW"], [6, 9, "DOUBLE_FORFEIT"], [8, 10, "BLACK_WIN"]],
  [[4, 1, "BLACK_WIN"], [3, 5, "WHITE_WIN"], [7, 2, "DRAW"], [10, 6, "WHITE_WIN"], [9, 8, "DRAW_FORFEIT"]],
  [[1, 5, "WHITE_WIN"], [6, 2, "BLACK_WIN"], [3, 7, "DRAW"], [8, 4, "DRAW"], [10, 9, "WHITE_WIN"]],
  [[6, 1, "DRAW"], [2, 5, "WHITE_WIN"], [4, 7, "WHITE_WIN"], [8, 3, "BLACK_WIN"], [9, null, "BYE"]],
  [[1, 7, "WHITE_WIN"], [3, 6, "DRAW"], [5, 8, "WHITE_WIN"], [9, 11, "BLACK_WIN"], [2, 4, "DRAW"]],
  [[8, 1, "NOT_PLAYED"], [2, 3, "NOT_PLAYED"], [4, 6, "NOT_PLAYED"], [7, 11, "NOT_PLAYED"], [5, null, "HALF_POINT_BYE"], [9, null, "ZERO_POINT_BYE"]],
];

/** Individual types only (team reports read board games; see `buildFixture`). */
export function buildRichFixture(type: TournamentTypeName): Fixture {
  const base = buildFixture(type);
  const players: Row[] = [
    player(1, "Hero, Hanna", { title: "WIM", sex: "w", ratingNational: 2380, ratingInternational: 2390, ratingInternationalAtStart: 2385, fideId: "2001", nationalId: "N1", club: "SC Hero", dwzIndex: 30, birthDate: d("2004-02-03") }),
    player(2, "Grand, Gustav", { title: "GM", ratingNational: 2480, ratingInternational: 2500, fideId: "2002", club: "SV Grand" }),
    player(3, "Inter, Ida", { title: "IM", sex: "w", ratingNational: 2430, ratingInternational: 2450, fideId: "2003", federation: "AUT" }),
    player(4, "Master, Marc", { title: "IM", ratingNational: 2390, ratingInternational: 2400, fideId: "2004", federation: "FRA" }),
    player(5, "Fide, Franz", { title: "FM", ratingNational: 2340, ratingInternational: 2350, fideId: "2005" }),
    player(6, "Woman, Wera", { title: "WGM", sex: "w", ratingNational: 2290, ratingInternational: 2300, fideId: "2006", federation: "ITA" }),
    player(7, "Plain, Paul", { ratingNational: 2240, ratingInternational: 2250, fideId: "2007" }),
    player(8, "Club, Carl", { ratingNational: 2190, ratingInternational: 2200, fideId: "2008", club: "SC Hero", kFactor: 40 }),
    player(9, "Unrated, Uwe", { ratingNational: 1500, ratingInternational: 0 }),
    player(10, "Quit, Quentin", { title: "IM", ratingNational: 2410, ratingInternational: 2420, fideId: "2010", federation: "NED", active: false }),
    player(11, "Late, Lars", { ratingNational: 2090, ratingInternational: 2100, fideId: "2011", federation: "ESP", kFactor: 40 }),
  ];
  const P = Object.fromEntries(players.map((p) => [p.id as string, p]));
  const isKo = type === "KNOCKOUT";

  const rounds: Row[] = GAMES.map((games, i) => {
    const n = i + 1;
    const id = `r${n}`;
    return {
      id,
      tournamentId: "t1",
      roundNumber: n,
      status: n <= 7 ? "COMPLETED" : "PAIRED",
      stageId: "s0",
      chess960Sp: null,
      koBracketType: null,
      koRoundIndex: isKo ? Math.min(i, 2) : null,
      // A tied knockout match resolved by a rapid game and an armageddon.
      koTiebreakStage: isKo ? (n === 6 ? "RAPID" : n === 7 ? "ARMAGEDDON" : null) : null,
      teamPairings: [],
      pairings: games.map(([w, b, result], j) => {
        const white = P[`p${w}`];
        const black = b === null ? null : P[`p${b}`];
        return {
          id: `${id}-b${j + 1}`,
          roundId: id,
          boardNumber: j + 1,
          whitePlayerId: white.id,
          blackPlayerId: black ? black.id : null,
          whitePlayer: white,
          blackPlayer: black,
          result,
        };
      }),
    };
  });

  const stages = base.stages.map((s) => ({ ...s, rounds: 9, roundsList: rounds }));
  return {
    ...base,
    tournament: { ...base.tournament, rounds: 9, players, roundsList: rounds, stages },
    players,
    rounds,
    stages,
  };
}
