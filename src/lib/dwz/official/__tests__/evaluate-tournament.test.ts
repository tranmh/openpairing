// The official DWZ evaluation of one tournament (the report's numbers):
// tournament rows → the official engine's input → the report rows.
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { dwzRatedGames, type DwzRatedGame, type DwzRatedRound } from "@/lib/dwz/rated-games";
import {
  evaluateOfficialDwz,
  parseOfficialDwzAlgorithm,
  runOfficialEvaluation,
  type OfficialDwzInput,
  type OfficialDwzPlayerInput,
} from "../evaluate-tournament";
import { createOfficialPlayerGameData } from "../types";

const END = new Date("2026-05-10T00:00:00Z");

function player(
  id: string,
  rating: number,
  extra: Partial<OfficialDwzPlayerInput> = {},
): OfficialDwzPlayerInput {
  return {
    id,
    name: `Player ${id}`,
    ratingNational: rating,
    ratingNationalAtStart: null,
    dwzIndex: rating > 0 ? 10 : null,
    birthDate: new Date("1980-01-01T00:00:00Z"),
    ...extra,
  };
}

function game(
  round: number,
  white: string,
  black: string | null,
  result: GameResult,
): DwzRatedGame {
  return { round, whitePlayerId: white, blackPlayerId: black, result };
}

/**
 * The engine's own fixture "full pipeline, unrated newcomer → 790"
 * (go-parity.test.ts) as a tournament: the newcomer N meets five players
 * rated 1100 and scores ½ / 5.
 */
type EditableInput = OfficialDwzInput & {
  players: OfficialDwzPlayerInput[];
  games: DwzRatedGame[];
};

function newcomerTournament(extraGames: DwzRatedGame[] = []): EditableInput {
  return {
    referenceDate: END,
    players: [
      player("n", 0, { dwzIndex: null }),
      player("a", 1100),
      player("b", 1100),
      player("c", 1100),
      player("d", 1100),
      player("e", 1100),
    ],
    games: [
      game(1, "n", "a", "DRAW"),
      game(2, "b", "n", "WHITE_WIN"),
      game(3, "n", "c", "BLACK_WIN"),
      game(4, "d", "n", "WHITE_WIN"),
      game(5, "n", "e", "BLACK_WIN"),
      ...extraGames,
    ],
  };
}

function rowOf(input: OfficialDwzInput, id: string, algorithm: "botwinnik" | "aljechin" = "botwinnik") {
  const row = evaluateOfficialDwz(input, algorithm).rows.find((r) => r.playerId === id);
  if (!row) throw new Error(`no row for ${id}`);
  return row;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}

describe("parity with the engine's own fixtures", () => {
  it("Botwinnik: the unrated newcomer of the Go fixture gets 790", () => {
    const row = rowOf(newcomerTournament(), "n");
    expect(row.newRating).toBe(790);
    expect(row.oldRating).toBe(0);
    expect(row.points).toBe(0.5);
    expect(row.games).toBe(5);
    expect(row.ignored).toBe(false);
    expect(row.reason).toBeNull();
  });

  it("Aljechin: the 1800 adult of the Go fixture who beats four 1500s gets 1804", () => {
    const input: OfficialDwzInput = {
      referenceDate: END,
      players: [
        player("p", 1800, { birthDate: new Date("1990-03-01T00:00:00Z") }),
        player("o1", 1500),
        player("o2", 1500),
        player("o3", 1500),
        player("o4", 1500),
      ],
      games: [
        game(1, "p", "o1", "WHITE_WIN"),
        game(2, "o2", "p", "BLACK_WIN"),
        game(3, "p", "o3", "WHITE_WIN"),
        game(4, "o4", "p", "BLACK_WIN"),
      ],
    };
    const row = rowOf(input, "p", "aljechin");
    expect(row.newRating).toBe(1804);
    expect(row).not.toHaveProperty("jCoefficient");
    expect(row.points).toBe(4);
    expect(row.games).toBe(4);
    // Expected at the OLD rating: four times P(1800 - 1500) = 4 × 0.85.
    expect(row.expected).toBeCloseTo(3.4, 10);
  });

  it("every row equals the engine run on the hand-built engine input", () => {
    const input = newcomerTournament([game(6, "a", "b", "DRAW"), game(6, "c", "d", "WHITE_WIN")]);
    const rows = evaluateOfficialDwz(input, "botwinnik").rows;
    // n = 1, a..e = 2..6 in player order; ages 46 at 2026-05-10.
    const card = (id: number, oldRating: number, games: [number, number, number][]) =>
      createOfficialPlayerGameData({
        id,
        oldRating,
        age: 46,
        games: games.map(([opponentId, opponentRating, result]) => ({ opponentId, opponentRating, result })),
      });
    const engine = runOfficialEvaluation(
      [
        card(1, 0, [[2, 1100, 0.5], [3, 1100, 0], [4, 1100, 0], [5, 1100, 0], [6, 1100, 0]]),
        card(2, 1100, [[1, 0, 0.5], [3, 1100, 0.5]]),
        card(3, 1100, [[1, 0, 1], [2, 1100, 0.5]]),
        card(4, 1100, [[1, 0, 1], [5, 1100, 1]]),
        card(5, 1100, [[1, 0, 1], [4, 1100, 0]]),
        card(6, 1100, [[1, 0, 1]]),
      ],
      "botwinnik",
    );
    expect(rows.map((r) => [r.playerId, r.newRating, r.points, r.games])).toEqual(
      ["n", "a", "b", "c", "d", "e"].map((id, i) => [
        id,
        engine[i].newRating,
        engine[i].points,
        engine[i].gamesCount,
      ]),
    );
  });
});

describe("which games count", () => {
  it("forfeits are left out (all four forfeit results)", () => {
    const forfeits: GameResult[] = ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"];
    const input = newcomerTournament(forfeits.map((r, i) => game(6 + i, "n", "a", r)));
    const row = rowOf(input, "n");
    expect(row.games).toBe(5);
    expect(row.points).toBe(0.5);
    expect(row.newRating).toBe(790);
  });

  it("byes are left out (bye results and a game without black)", () => {
    const input = newcomerTournament([
      game(6, "n", null, "BYE"),
      game(7, "n", null, "HALF_POINT_BYE"),
      game(8, "n", null, "ZERO_POINT_BYE"),
      game(9, "n", "a", "BYE"),
    ]);
    const row = rowOf(input, "n");
    expect(row.games).toBe(5);
    expect(row.newRating).toBe(790);
  });

  it("a player without a counted game is not in the evaluation", () => {
    const input = newcomerTournament([game(6, "z", null, "BYE")]);
    input.players.push(player("z", 1500));
    const ids = evaluateOfficialDwz(input, "botwinnik").rows.map((r) => r.playerId);
    expect(ids).toEqual(["n", "a", "b", "c", "d", "e"]);
  });

  it("team boards count like individual games", () => {
    const individual: DwzRatedRound[] = [
      {
        roundNumber: 1,
        pairings: newcomerTournament().games.map(({ whitePlayerId, blackPlayerId, result }) => ({
          whitePlayerId,
          blackPlayerId,
          result,
        })),
        teamPairings: [],
      },
    ];
    const team: DwzRatedRound[] = [
      {
        roundNumber: 1,
        pairings: [],
        teamPairings: [
          { boardPairings: individual[0].pairings.slice(0, 2) },
          { boardPairings: individual[0].pairings.slice(2) },
        ],
      },
    ];
    const base = newcomerTournament();
    const fromIndividual = evaluateOfficialDwz({ ...base, games: dwzRatedGames(individual) }, "botwinnik");
    const fromTeam = evaluateOfficialDwz({ ...base, games: dwzRatedGames(team) }, "botwinnik");
    expect(fromTeam.rows).toEqual(fromIndividual.rows);
    expect(fromTeam.rows.find((r) => r.playerId === "n")?.newRating).toBe(790);
  });

  it("the games of a KO tiebreak sub-round are left out", () => {
    const rounds: DwzRatedRound[] = [
      {
        roundNumber: 1,
        pairings: newcomerTournament().games.map(({ whitePlayerId, blackPlayerId, result }) => ({
          whitePlayerId,
          blackPlayerId,
          result,
        })),
        teamPairings: [],
      },
      {
        roundNumber: 2,
        koTiebreakStage: "RAPID",
        pairings: [{ whitePlayerId: "n", blackPlayerId: "a", result: "WHITE_WIN" }],
        teamPairings: [],
      },
    ];
    const row = rowOf({ ...newcomerTournament(), games: dwzRatedGames(rounds) }, "n");
    expect(row.games).toBe(5);
    expect(row.newRating).toBe(790);
  });

  it("the start-of-tournament rating wins over the live rating", () => {
    const input = newcomerTournament();
    input.players[1] = player("a", 1300, { ratingNationalAtStart: 1100 });
    expect(rowOf(input, "a").oldRating).toBe(1100);
    expect(rowOf(input, "n").newRating).toBe(790);
  });
});

describe("players the engine cannot rate", () => {
  it("an unrated player with too few rated opponents is ignored, with the reason", () => {
    const input = newcomerTournament();
    input.games = input.games.slice(0, 3);
    const row = rowOf(input, "n");
    expect(row.ignored).toBe(true);
    expect(row.newRating).toBeNull();
    expect(row.reason).toBe("unratedNoFirstRating");
  });

  it("an unrated player who scored nothing gets no first rating", () => {
    const input = newcomerTournament();
    input.games[0] = game(1, "n", "a", "BLACK_WIN");
    const row = rowOf(input, "n");
    expect(row.ignored).toBe(true);
    expect(row.reason).toBe("unratedNoFirstRating");
  });

  it("Aljechin: a rated player who met only unrated players keeps no new rating", () => {
    const input: OfficialDwzInput = {
      referenceDate: END,
      players: [player("p", 1800), player("u1", 0), player("u2", 0)],
      games: [game(1, "p", "u1", "WHITE_WIN"), game(2, "u2", "p", "DRAW")],
    };
    const row = rowOf(input, "p", "aljechin");
    expect(row.newRating).toBeNull();
    expect(row.reason).toBe("noRatedOpponent");
    expect(row.performance).toBeNull();
  });

  it("Botwinnik: a rated player who met only unrated players keeps no new rating", () => {
    const input: OfficialDwzInput = {
      referenceDate: END,
      players: [player("p", 1800), player("u1", 0), player("u2", 0)],
      games: [game(1, "p", "u1", "WHITE_WIN"), game(2, "u2", "p", "DRAW")],
    };
    const row = rowOf(input, "p", "botwinnik");
    expect(row.newRating).toBeNull();
    expect(row.reason).toBe("noRatedOpponent");
    expect(row.performance).toBeNull();
    expect(row.games).toBe(2);
    expect(row.points).toBe(1.5);
  });

  it("a missing birth date is flagged (the preview then counts an adult)", () => {
    const input = newcomerTournament();
    input.players[0] = player("n", 0, { birthDate: null, dwzIndex: null });
    const row = rowOf(input, "n");
    expect(row.birthDateMissing).toBe(true);
    expect(row).not.toHaveProperty("jCoefficient");
    expect(row.newRating).toBe(790);
  });
});

describe("the preview engine beside each row", () => {
  // Rated: the preview's §3.5 formula with E from age and index. A youth
  // (age ≤ 20) gets a larger E than an adult, so a birth date matters to the
  // preview column only (the engine ignores the age).
  function heroTournament(birthDate: Date | null): EditableInput {
    const others = ["a", "b", "c", "d", "e"];
    return {
      referenceDate: END,
      players: [player("h", 1800, { birthDate, dwzIndex: 10 }), ...others.map((id) => player(id, 1800))],
      games: [
        game(1, "h", "a", "WHITE_WIN"),
        game(2, "b", "h", "BLACK_WIN"),
        game(3, "h", "c", "WHITE_WIN"),
        game(4, "d", "h", "DRAW"),
        game(5, "h", "e", "BLACK_WIN"),
      ],
    };
  }

  it("previewNewRating is the preview engine's result on the same counted games", () => {
    const row = rowOf(heroTournament(new Date("1980-01-01T00:00:00Z")), "h");
    expect(row.previewNewRating).toBe(1827);
  });

  it("the preview takes the age at the reference date: a youth moves further", () => {
    const adult = rowOf(heroTournament(new Date("1980-01-01T00:00:00Z")), "h").previewNewRating!;
    const youth = rowOf(heroTournament(new Date("2012-01-01T00:00:00Z")), "h").previewNewRating!;
    const unknown = rowOf(heroTournament(null), "h").previewNewRating!;
    expect(youth).toBeGreaterThan(adult);
    expect(unknown).toBe(adult);
  });

  it("an unrated player: the preview's first rating (performance), or null below five rated games", () => {
    expect(rowOf(newcomerTournament(), "n").previewNewRating).toEqual(expect.any(Number));
    const short = newcomerTournament();
    short.games = short.games.slice(0, 3);
    expect(rowOf(short, "n").previewNewRating).toBeNull();
  });
});

/**
 * CHARACTERIZATION — not verified numbers. The engine port (portal64godwz)
 * gives rated players results that are far from a DWZ change: Botwinnik
 * iterates every rated player to a performance rating, Aljechin damps the
 * change strongly. These pins exist so nobody mistakes the engine for a
 * verified DSB evaluation (docs/plans/open-issues-after-refactoring.md A19).
 */
describe("characterization: the engine on rated players (unverified)", () => {
  /** Six 1800s, a round robin: h scores `hero` (points per opponent), the others draw among themselves. */
  function roundRobin(hero: GameResult[]): EditableInput {
    const others = ["a", "b", "c", "d", "e"];
    const games: DwzRatedGame[] = others.map((id, i) => game(i + 1, "h", id, hero[i]));
    for (let i = 0; i < others.length; i++) {
      for (let j = i + 1; j < others.length; j++) games.push(game(6, others[i], others[j], "DRAW"));
    }
    return {
      referenceDate: END,
      players: [player("h", 1800), ...others.map((id) => player(id, 1800))],
      games,
    };
  }
  const W = "WHITE_WIN" as const;
  const D = "DRAW" as const;
  const L = "BLACK_WIN" as const;

  it("Botwinnik: 5/5 against five 1800s → 3099; the others on 2/5 → 1730", () => {
    const rows = evaluateOfficialDwz(roundRobin([W, W, W, W, W]), "botwinnik").rows;
    expect(rows.find((r) => r.playerId === "h")!.newRating).toBe(3099);
    for (const id of ["a", "b", "c", "d", "e"]) {
      expect(rows.find((r) => r.playerId === id)!.newRating).toBe(1730);
    }
  });

  it("Botwinnik: 3.5/5 → 1947 (the preview: 1827)", () => {
    const row = rowOf(roundRobin([W, W, W, D, L]), "h");
    expect(row.newRating).toBe(1947);
    expect(row.previewNewRating).toBe(1827);
  });

  it("Botwinnik: a 1700 with one loss to an 1800 → 559; a 1900 with one win → 3041", () => {
    const loss: OfficialDwzInput = {
      referenceDate: END,
      players: [player("p", 1700), player("o", 1800)],
      games: [game(1, "p", "o", "BLACK_WIN")],
    };
    expect(rowOf(loss, "p").newRating).toBe(559);
    const win: OfficialDwzInput = {
      referenceDate: END,
      players: [player("p", 1900), player("o", 1800)],
      games: [game(1, "p", "o", "WHITE_WIN")],
    };
    expect(rowOf(win, "p").newRating).toBe(3041);
  });

  it("Aljechin: 3/5 against five 1800s → +3 (the preview: +13)", () => {
    const row = rowOf(roundRobin([W, W, W, L, L]), "h", "aljechin");
    expect(row.newRating! - row.oldRating).toBe(3);
    expect(row.previewNewRating! - row.oldRating).toBe(13);
  });

  it("Expected is the score expected at the OLD rating, not at the engine's result", () => {
    const row = rowOf(roundRobin([W, W, W, W, W]), "h");
    expect(row.points).toBe(5);
    expect(row.expected).toBeCloseTo(2.5, 10);
    // An unrated player has no expected score at an old rating.
    expect(rowOf(newcomerTournament(), "n").expected).toBeNull();
  });
});

describe("rows", () => {
  it("carry the old rating with its index, expected score and performance", () => {
    const row = rowOf(newcomerTournament(), "a");
    expect(row).toMatchObject({ playerId: "a", name: "Player a", oldRating: 1100, oldIndex: 10, games: 1 });
    expect(typeof row.expected).toBe("number");
    expect(row.performance).toBeNull(); // met only the unrated newcomer
    expect(rowOf(newcomerTournament(), "n").performance).toBe(
      // average 1100 + PE(0.10) = 1100 - 381
      719,
    );
  });
});

describe("inputs are not mutated", () => {
  it("evaluateOfficialDwz leaves the tournament rows as they were", () => {
    const input = newcomerTournament();
    const before = structuredClone(input);
    deepFreeze(input);
    evaluateOfficialDwz(input, "botwinnik");
    evaluateOfficialDwz(input, "aljechin");
    expect(input).toEqual(before);
  });

  it("runOfficialEvaluation runs on a clone of the engine input", () => {
    const cards = [
      createOfficialPlayerGameData({
        id: 1,
        oldRating: 1500,
        games: [{ opponentId: 2, opponentRating: 1500, result: 1 }],
      }),
      createOfficialPlayerGameData({
        id: 2,
        oldRating: 1500,
        games: [{ opponentId: 1, opponentRating: 1500, result: 0 }],
      }),
    ];
    const before = structuredClone(cards);
    const out = runOfficialEvaluation(cards, "botwinnik");
    expect(cards).toEqual(before);
    expect(out[0].newRating).toBeGreaterThan(1500);
    expect(out[0]).not.toBe(cards[0]);
  });
});

describe("both algorithms", () => {
  it("give different numbers for the same tournament", () => {
    const input = newcomerTournament();
    const b = evaluateOfficialDwz(input, "botwinnik");
    const a = evaluateOfficialDwz(input, "aljechin");
    expect(b.algorithm).toBe("botwinnik");
    expect(a.algorithm).toBe("aljechin");
    expect(a.rows.find((r) => r.playerId === "n")?.newRating).not.toBe(
      b.rows.find((r) => r.playerId === "n")?.newRating,
    );
  });

  it("parseOfficialDwzAlgorithm: Botwinnik by default, unknown values refused to the default", () => {
    expect(parseOfficialDwzAlgorithm(undefined)).toBe("botwinnik");
    expect(parseOfficialDwzAlgorithm("botwinnik")).toBe("botwinnik");
    expect(parseOfficialDwzAlgorithm("aljechin")).toBe("aljechin");
    expect(parseOfficialDwzAlgorithm("elo")).toBe("botwinnik");
    expect(parseOfficialDwzAlgorithm(["aljechin"])).toBe("botwinnik");
  });
});
