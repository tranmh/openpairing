// Arbiter cases: which games a DWZ evaluation reads (rated-games.ts), the age
// the preview takes (age.ts), and the preview loader's game rule (loader.ts):
// forfeits, byes and games without a result are never rated.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: vi.fn() },
    tournament: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    boardPairing: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { DWZ_RATED_ROUNDS, dwzRatedGames, type DwzRatedRound } from "../rated-games";
import { ageFromBirthDate } from "../age";
import { loadPlayerDwzHistory } from "../loader";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mockPlayer = db.player.findFirst as any;
const mockTournament = db.tournament.findUnique as any;
const mockPairings = db.pairing.findMany as any;
const mockBoardPairings = db.boardPairing.findMany as any;
/* eslint-enable @typescript-eslint/no-explicit-any */

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

describe("ageFromBirthDate", () => {
  it.each([
    ["no birth date", null, utc(2026, 6, 1), null],
    ["born on the reference day", utc(2026, 6, 1), utc(2026, 6, 1), 0],
    ["day before the 20th birthday", utc(2006, 6, 2), utc(2026, 6, 1), 19],
    ["on the 20th birthday", utc(2006, 6, 1), utc(2026, 6, 1), 20],
    ["day after the 20th birthday", utc(2006, 5, 31), utc(2026, 6, 1), 20],
    ["25 years 364 days", utc(2000, 6, 2), utc(2026, 6, 1), 25],
    ["born after the reference date", utc(2027, 1, 1), utc(2026, 6, 1), null],
    ["leap-day birth, 10 years later", utc(2016, 2, 29), utc(2026, 3, 1), 10],
    ["veteran", utc(1940, 1, 1), utc(2026, 6, 1), 86],
    ["year-only birth (Jan 1) before the tournament", utc(2010, 1, 1), utc(2026, 6, 1), 16],
  ])("%s → %s", (_label, birth, ref, age) => {
    expect(ageFromBirthDate(birth, ref)).toBe(age);
  });
});

function round(
  roundNumber: number,
  pairings: DwzRatedRound["pairings"],
  teamBoards: DwzRatedRound["pairings"][] = [],
  koTiebreakStage?: string | null,
): DwzRatedRound {
  return {
    roundNumber,
    koTiebreakStage,
    pairings,
    teamPairings: teamBoards.map((boardPairings) => ({ boardPairings })),
  };
}

describe("dwzRatedGames", () => {
  it("no rounds → no games", () => {
    expect(dwzRatedGames([])).toEqual([]);
  });

  it("keeps every result and the bye (black null) — the consumers decide what is rated", () => {
    const games = dwzRatedGames([
      round(1, [
        { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
        { whitePlayerId: "c", blackPlayerId: "d", result: "DOUBLE_FORFEIT" },
        { whitePlayerId: "e", blackPlayerId: null, result: "BYE" },
      ]),
    ]);
    expect(games).toEqual([
      { round: 1, whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" },
      { round: 1, whitePlayerId: "c", blackPlayerId: "d", result: "DOUBLE_FORFEIT" },
      { round: 1, whitePlayerId: "e", blackPlayerId: null, result: "BYE" },
    ]);
  });

  it("team rounds: board games of every match, in match then board order", () => {
    const games = dwzRatedGames([
      round(1, [], [
        [
          { whitePlayerId: "h1", blackPlayerId: "a1", result: "DRAW" },
          { whitePlayerId: "a2", blackPlayerId: "h2", result: "BLACK_WIN" },
        ],
        [{ whitePlayerId: "x1", blackPlayerId: "y1", result: "WHITE_WIN_FORFEIT" }],
      ]),
    ]);
    expect(games.map((g) => g.whitePlayerId)).toEqual(["h1", "a2", "x1"]);
    expect(games.every((g) => g.round === 1)).toBe(true);
  });

  it("a KO tiebreak sub-round handed in from elsewhere is skipped", () => {
    const games = dwzRatedGames([
      round(1, [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }]),
      round(2, [{ whitePlayerId: "b", blackPlayerId: "a", result: "WHITE_WIN" }], [], "RAPID"),
      round(3, [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }]),
    ]);
    expect(games.map((g) => g.round)).toEqual([1, 3]);
  });

  it("koTiebreakStage null or absent both count as a classical round", () => {
    const games = dwzRatedGames([
      round(1, [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }], [], null),
      round(2, [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }]),
    ]);
    expect(games).toHaveLength(2);
  });

  it("keeps the order the rounds are given in (the query orders by round number)", () => {
    const games = dwzRatedGames([
      round(4, [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW" }]),
      round(5, [{ whitePlayerId: "c", blackPlayerId: "d", result: "DRAW" }]),
    ]);
    expect(games.map((g) => g.round)).toEqual([4, 5]);
  });

  it("does not leak extra row fields into the games", () => {
    const games = dwzRatedGames([
      round(1, [
        { whitePlayerId: "a", blackPlayerId: "b", result: "DRAW", extra: 1 } as never,
      ]),
    ]);
    expect(Object.keys(games[0]!).sort()).toEqual(["blackPlayerId", "result", "round", "whitePlayerId"]);
  });

  it("the query reads completed rounds only, no KO tiebreak sub-round, by round number", () => {
    expect(DWZ_RATED_ROUNDS.where).toEqual({ status: "COMPLETED", koTiebreakStage: null });
    expect(DWZ_RATED_ROUNDS.orderBy).toEqual({ roundNumber: "asc" });
  });
});

function playerRow(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Spieler, Paul",
    ratingNational: 1600,
    ratingNationalAtStart: 1600,
    ratingInternational: 0,
    ratingInternationalAtStart: null,
    kFactor: null,
    dwzIndex: 20,
    birthDate: utc(1980, 5, 5),
    publicRemark: null,
    ...over,
  };
}

function opp(name: string, rating: number) {
  return {
    name,
    ratingNational: rating,
    ratingNationalAtStart: rating,
    ratingInternational: 0,
    ratingInternationalAtStart: null,
  };
}

function pairing(roundNumber: number, result: string, asWhite: boolean, opponent: ReturnType<typeof opp> | null) {
  return {
    result,
    whitePlayerId: asWhite ? "p1" : opponent ? "o" + roundNumber : null,
    blackPlayerId: asWhite ? (opponent ? "o" + roundNumber : null) : "p1",
    round: { roundNumber },
    whitePlayer: asWhite ? null : opponent,
    blackPlayer: asWhite ? opponent : null,
  };
}

describe("loadPlayerDwzHistory — which games count", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTournament.mockResolvedValue({ dateFrom: utc(2026, 6, 1), sortingDisplay: "NATIONAL_RATING" });
    mockPlayer.mockResolvedValue(playerRow());
    mockPairings.mockResolvedValue([]);
    mockBoardPairings.mockResolvedValue([]);
  });

  it.each([
    ["WHITE_WIN_FORFEIT"],
    ["BLACK_WIN_FORFEIT"],
    ["DOUBLE_FORFEIT"],
    ["DRAW_FORFEIT"],
    ["NOT_PLAYED"],
  ])("a %s game with a real opponent is not rated", async (result) => {
    mockPairings.mockResolvedValue([
      pairing(1, "DRAW", true, opp("Gleich, Gustav", 1600)),
      pairing(2, result, true, opp("Stark, Stefan", 2200)),
    ]);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    const last = payload!.history.at(-1)!.snapshot!;
    expect(last.gamesCounted).toBe(1);
    expect(last.delta).toBe(0); // a draw against an equal opponent
  });

  it.each([["BYE"], ["HALF_POINT_BYE"], ["ZERO_POINT_BYE"]])(
    "a %s (no opponent) is not rated",
    async (result) => {
      mockPairings.mockResolvedValue([
        pairing(1, result, true, null),
        pairing(2, "WHITE_WIN", true, opp("Gleich, Gustav", 1600)),
      ]);
      const payload = await loadPlayerDwzHistory("t1", "p1");
      expect(payload!.history[0]!.snapshot).toBeNull();
      expect(payload!.history[1]!.snapshot!.gamesCounted).toBe(1);
    },
  );

  it("an unplayed game is excluded from the Elo preview too", async () => {
    mockPlayer.mockResolvedValue(playerRow({ ratingInternational: 1800, ratingInternationalAtStart: 1800 }));
    mockPairings.mockResolvedValue([
      {
        ...pairing(1, "NOT_PLAYED", true, null),
        blackPlayerId: "o1",
        blackPlayer: { ...opp("Gegner, Georg", 1600), ratingInternational: 1800, ratingInternationalAtStart: 1800 },
      },
    ]);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload!.elo.history[0]!.snapshot).toBeNull();
  });

  it("a team board game counts like an individual game", async () => {
    mockBoardPairings.mockResolvedValue([
      {
        result: "BLACK_WIN",
        whitePlayerId: "o1",
        blackPlayerId: "p1",
        teamPairing: { round: { roundNumber: 1 } },
        whitePlayer: opp("Brett, Bernd", 1600),
        blackPlayer: null,
      },
    ]);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    const snap = payload!.history[0]!.snapshot!;
    expect(snap.W).toBe(1);
    // E 22 (1600 adult), ΔR = 800·0.5/23 = 17.4 → 1617
    expect(snap.ratingNew).toBe(1617);
  });

  it("the age is taken at the tournament's first day: a 19-year-old gaining gets the youth coefficient", async () => {
    // Born 2006-06-02, tournament 2026-06-01 → 19 → J 5, fB 0.8 for 1600.
    mockPlayer.mockResolvedValue(playerRow({ birthDate: utc(2006, 6, 2) }));
    mockPairings.mockResolvedValue([pairing(1, "WHITE_WIN", true, opp("Gleich, Gustav", 1600))]);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload!.player.age).toBe(19);
    // E0 = 6.5536 + 5 = 11.5536 · 0.8 = 9.24 → 9; ΔR = 800·0.5/10 = 40
    expect(payload!.history[0]!.snapshot!.E).toBe(9);
    expect(payload!.history[0]!.snapshot!.ratingNew).toBe(1640);
  });
});
