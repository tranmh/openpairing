/** The standings of a Swiss with several games per round (docs/plans/swiss-encounters.md). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EncounterMode, EncounterScoring, GameResult } from "@/generated/prisma/client";
import { ENCOUNTER_DEFAULTS } from "@/lib/encounter/config";
import { db } from "@/lib/db";
import { calculateStandings } from "../calculator";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));
const mocked = vi.mocked(db, { partial: true, deep: true });

const W = "WHITE_WIN", B = "BLACK_WIN", D = "DRAW", O = "NOT_PLAYED";
const game = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult, encounterResults: GameResult[] | null = null) => ({
  whitePlayerId, blackPlayerId, result, encounterResults,
});

function setup(
  settings: { games?: number; mode?: EncounterMode; scoring?: EncounterScoring; win?: number; draw?: number },
  rounds: ReturnType<typeof game>[][],
  tiebreaks: string[] = [],
) {
  mocked.tournament.findUnique.mockResolvedValue({
    ...ENCOUNTER_DEFAULTS,
    type: "SWISS",
    encounterGames: settings.games ?? 3,
    encounterMode: settings.mode ?? "FIXED_GAMES",
    encounterScoring: settings.scoring ?? "GAMES",
    encounterPointsWin: settings.win ?? 1,
    encounterPointsDraw: settings.draw ?? 0.5,
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
  } as never);
  mocked.player.findMany.mockResolvedValue(
    ["a", "b", "c", "d", "e"].map((id, i) => ({
      id, name: id, active: true, ratingNational: 2000 - i * 10, ratingInternational: 0, ratingNationalAtStart: null,
      ratingInternationalAtStart: null, startingRank: i + 1, rankCorrection: null, pointsAdd: null, dwzIndex: null, kFactor: null, birthDate: null,
    })) as never,
  );
  mocked.round.findMany.mockResolvedValue(rounds.map((pairings, i) => ({ roundNumber: i + 1, status: "COMPLETED", pairings })) as never);
  mocked.tiebreakConfig.findMany.mockResolvedValue(
    tiebreaks.map((tiebreakType, i) => ({ id: `${i}`, tournamentId: "t1", tiebreakType, priority: i, parameters: {} })) as never,
  );
}
const table = async () => (await calculateStandings("t1")).rows;
const scores = async () => Object.fromEntries((await table()).map((r) => [r.playerId, r.score]));

beforeEach(() => vi.clearAllMocks());

// a beats b 3 : 0, c beats d 2 : 1, e has the bye.
const ROUND = [game("a", "b", W, [W, W, W]), game("c", "d", W, [W, B, W]), game("e", null, "BYE")];

describe("the three ways to score", () => {
  it("every single game: 3, 2 and the bye's two wins", async () => {
    setup({}, [ROUND]);
    expect(await scores()).toEqual({ a: 3, b: 0, c: 2, d: 1, e: 2 });
  });

  it("only the outcome: level points are not split by the games", async () => {
    setup({ scoring: "MATCH", win: 2, draw: 1 }, [ROUND]);
    expect(await scores()).toEqual({ a: 2, b: 0, c: 2, d: 0, e: 2 });
    const rows = await table();
    expect(rows.every((r) => r.tiebreaks.length === 0)).toBe(true);
    expect(rows.slice(0, 3).map((r) => r.rank)).toEqual([1, 1, 1]);
  });

  it("outcome, then the game difference before every configured tiebreak", async () => {
    // c, seeded behind a, wins higher: ahead by the difference although Buchholz speaks for a.
    setup({ scoring: "MATCH_THEN_GAME_DIFFERENCE" }, [[game("a", "b", W, [W, B, W]), game("c", "d", W, [W, W, W]), game("e", null, "BYE")]], ["BUCHHOLZ"]);
    const rows = await table();
    expect(rows.map((r) => r.playerId)).toEqual(["c", "e", "a", "b", "d"]);
    expect(rows[0].tiebreaks.map((t) => t.type)).toEqual(["ENCOUNTER_GAME_DIFFERENCE", "BUCHHOLZ"]);
    expect(rows.map((r) => r.tiebreaks[0].value)).toEqual([3, 2, 1, -1, -3]);
  });
});

it("best of 3: only the games played score, drawn games included", async () => {
  setup({ mode: "BEST_OF" }, [[game("a", "b", W, [W, W, O]), game("c", "d", D, [D, D, D])]]);
  expect(await scores()).toEqual({ a: 2, b: 0, c: 1.5, d: 1.5, e: 0 });
});

it("Buchholz adds the opponents' table points", async () => {
  setup({}, [ROUND, [game("a", "c", W, [W, W, B]), game("e", "d", B, [B, B, B]), game("b", null, "BYE")]], ["BUCHHOLZ"]);
  const rows = await table();
  // Totals: a 5, b 2, c 3, d 4, e 2. a met b and c.
  expect(Object.fromEntries(rows.map((r) => [r.playerId, r.score]))).toEqual({ a: 5, b: 2, c: 3, d: 4, e: 2 });
  expect(rows.find((r) => r.playerId === "a")!.tiebreaks[0].value).toBe(5);
  expect(rows.find((r) => r.playerId === "c")!.tiebreaks[0].value).toBe(9);
});

it("one game per round: the encounter columns change nothing", async () => {
  const rounds = [[game("a", "b", W), game("c", "d", D), game("e", null, "BYE")]];
  setup({ games: 1, scoring: "MATCH_THEN_GAME_DIFFERENCE", win: 9 }, rounds, ["BUCHHOLZ"]);
  const rows = await table();
  expect(Object.fromEntries(rows.map((r) => [r.playerId, r.score]))).toEqual({ a: 1, b: 0, c: 0.5, d: 0.5, e: 1 });
  expect(rows[0].tiebreaks.map((t) => t.type)).toEqual(["BUCHHOLZ"]);
});
