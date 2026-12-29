import { describe, expect, test } from "vitest";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { individualRandomGames, isBracketRound, simulationRating, teamRandomGames, type TeamMatchRow } from "../fill-round";
import { fillRandomResults, matchScores } from "../random-results";

const shape = (over: Partial<Parameters<typeof isBracketRound>[0]> = {}) => ({
  pairingSystem: null,
  koRoundIndex: null,
  koTiebreakStage: null,
  koBracketType: null,
  wamPhase: null,
  ...over,
});
const rated = (r: number) => ({ ratingNational: r, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null });

describe("isBracketRound", () => {
  test.each([
    ["SWISS", shape(), false],
    ["ROUND_ROBIN", shape(), false],
    ["WAM", shape({ wamPhase: "GROUP" }), false],
    ["SWISS_TEAM", shape(), false],
    ["RR_TEAM", shape(), false],
    ["KNOCKOUT", shape(), true],
    ["KNOCKOUT_TEAM", shape(), true],
    ["SWISS", shape({ pairingSystem: "KNOCKOUT" }), true],
    ["SWISS", shape({ pairingSystem: "PLACEMENT_BRACKET" }), true],
    ["KNOCKOUT", shape({ koTiebreakStage: "ARMAGEDDON" }), true],
    ["WAM", shape({ wamPhase: "KO" }), true],
    ["KNOCKOUT", shape({ pairingSystem: "SWISS" }), false],
  ] as const)("%s with %o → %s", (type, round, expected) => {
    expect(isBracketRound(round, type)).toBe(expected);
  });
});

describe("simulationRating", () => {
  test("the higher of national / international, start snapshot first", () => {
    expect(simulationRating({ ratingNational: 1500, ratingInternational: 1700, ratingNationalAtStart: 1600, ratingInternationalAtStart: null })).toBe(1700);
    expect(simulationRating({ ratingNational: 1500, ratingInternational: 1700, ratingNationalAtStart: 1800, ratingInternationalAtStart: 1650 })).toBe(1800);
    expect(simulationRating(null)).toBe(0);
  });
});

describe("individualRandomGames", () => {
  test("knockout games of one slot form a match, side A = game 1's white", () => {
    const games = individualRandomGames(
      [
        { id: "g2", boardNumber: 1, result: "NOT_PLAYED", koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "b", blackPlayerId: "a", whitePlayer: rated(1), blackPlayer: rated(1) },
        { id: "g1", boardNumber: 1, result: "NOT_PLAYED", koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "a", blackPlayerId: "b", whitePlayer: rated(1), blackPlayer: rated(1) },
      ],
      true,
    );
    expect(games.map((g) => [g.id, g.match])).toEqual([
      ["g1", { key: "slot:1", aIsWhite: true }],
      ["g2", { key: "slot:1", aIsWhite: false }],
    ]);
  });

  test("not a bracket: no matches", () => {
    const games = individualRandomGames(
      [{ id: "g", boardNumber: 1, result: "NOT_PLAYED", koBracketSlot: null, koMatchNumber: null, whitePlayerId: "a", blackPlayerId: null, whitePlayer: rated(1), blackPlayer: null }],
      false,
    );
    expect(games[0]).toMatchObject({ hasBlack: false });
    expect(games[0].match).toBeUndefined();
  });
});

describe("teamRandomGames", () => {
  test("a team knockout match filled by the simulation is never level by the stored match score", () => {
    const board = (id: string, n: number, white: string, black: string) => ({
      id, boardNumber: n, result: "NOT_PLAYED" as const, whitePlayerId: white, blackPlayerId: black, whitePlayer: rated(2000), blackPlayer: rated(2000),
    });
    const match: TeamMatchRow = {
      id: "tp1",
      koBracketSlot: 1,
      koMatchNumber: 1,
      homeTeamId: "H",
      awayTeamId: "A",
      homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }, { playerId: "h3" }, { playerId: "h4" }] },
      awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }, { playerId: "a3" }, { playerId: "a4" }] },
      boardPairings: [board("b1", 1, "h1", "a1"), board("b2", 2, "a2", "h2"), board("b3", 3, "h3", "a3"), board("b4", 4, "a4", "h4")],
    };
    for (let seed = 0; seed < 40; seed++) {
      const games = teamRandomGames([match], true);
      const writes = fillRandomResults(games, { seed, drawRate: 0.6, avoidTies: true });
      const boards = match.boardPairings.map((b) => ({ ...b, result: writes.find((w) => w.id === b.id)!.result }));
      const score = calculateTeamMatchScore(boards, new Set(["h1", "h2", "h3", "h4"]));
      expect(score.homeScore).not.toBe(score.awayScore);
      const s = matchScores(games.map((g) => ({ ...g, result: writes.find((w) => w.id === g.id)!.result }))).get("slot:1")!;
      expect([s.a, s.b]).toEqual([score.homeScore, score.awayScore]);
    }
  });
});
