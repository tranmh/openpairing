/**
 * The Swiss team generator's engine input with a late team
 * (docs/plans/arbiter-flexibility.md, Phase 4). A full missed round is the
 * pairing bye — `TeamPairing { awayTeamId: null }` — and a zero-point missed
 * round is no row (src/lib/late-entry/apply.ts `applyTeamMissedRounds`).
 *
 * `generateSwissTeamRound` hands the engine `teamRoundsToPastGames` (the bye
 * the outcome its match points stand for; the row-less round absent → TRF
 * "Z") and its own cumulative score per team, which counts the bye the same.
 *
 * altbach-day FINDING-16: the engine once counted a team bye as a win
 * whatever `matchPointsForBye` was, while the team standings (team-context.ts)
 * scored it `matchPointsForBye` match points. Both now follow the setting
 * (`teamByeEngineScore`, src/lib/team/bye-points.ts).
 */
import { describe, test, expect, vi } from "vitest";
import type { PairingInput } from "@/lib/pairing/types";
import { buildTeamContext } from "@/lib/tiebreak/team-context";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));

const team = (id: string, startingRank: number) => ({
  id,
  name: id,
  startingRank,
  active: true,
  members: [1, 2, 3, 4].map((boardNumber) => ({
    boardNumber,
    player: {
      id: `${id}${boardNumber}`,
      active: true,
      ratingNational: 2000 - startingRank * 50,
      ratingInternational: 0,
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
    },
  })),
});

const tp = (homeTeamId: string, awayTeamId: string | null, homeScore: number, awayScore: number) => ({
  homeTeamId,
  awayTeamId,
  homeScore,
  awayScore,
});

/** A–D played R1–R2; T joined after R2: R1 zero points (no row), R2 the bye row. */
const COMPLETED = [
  { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1), tp("C", "D", 2, 2)] },
  { roundNumber: 2, teamPairings: [tp("A", "C", 2.5, 1.5), tp("B", "D", 3, 1), tp("T", null, 4, 0)] },
];

vi.mock("@/lib/db", () => ({
  db: {
    team: { findMany: vi.fn(async () => [team("A", 1), team("B", 2), team("C", 3), team("D", 4), team("T", 5)]) },
    round: { findMany: vi.fn(async () => COMPLETED) },
  },
}));

const engineCall: { input?: PairingInput; scores?: Map<string, number> } = {};
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: () => ({
    generatePairingsWithTrf: vi.fn(async (input: PairingInput, scores: Map<string, number>) => {
      engineCall.input = input;
      engineCall.scores = scores;
      throw new Error("stop after the engine input");
    }),
  }),
}));
vi.mock("../block-answer", () => ({
  blockAnswer: vi.fn(() => ({ status: 409, body: "engine failed" })),
  refusalAnswer: vi.fn(() => ({ status: 400, body: "refused" })),
  answeredBlock: vi.fn(() => undefined),
}));
// The module mocks keep every other export of the real module: a shared
// persist helper may import more of them than the generator does today.
vi.mock("@/lib/stages/stage-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/stage-status")>()),
  markStageActive: vi.fn(),
}));
vi.mock("@/lib/chess960", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chess960")>()),
  stampChess960Positions: vi.fn(),
}));
vi.mock("../notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../notify")>()),
  auditRoundGenerated: vi.fn(),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
}));

import type { RoundGenerationContext } from "../context";
import { generateSwissTeamRound } from "../swiss-team";

const ctx = {
  id: "t1",
  session: { user: { id: "u1" } },
  tournament: {
    id: "t1",
    boardCount: 4,
    rounds: 5,
    sortingDisplay: "NATIONAL_RATING",
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
    initialColor: null,
    pairingEngine: "BBP_PAIRINGS",
    pointsForBye: 1,
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    matchPointsForBye: 2,
  },
  activeStage: { id: "stage-0", pairingSystem: "SWISS_TEAM" },
  stageSwissOverrides: {},
  nextRoundNumber: 3,
  byeResult: "BYE",
  t: { tp: (k: string) => k, tsd: (k: string) => k, tApi: (k: string) => k },
} as unknown as RoundGenerationContext;

describe("generateSwissTeamRound — the engine input of a late team", () => {
  test("the bye row is a win in the history and in the injected score; the row-less round is absent", async () => {
    await generateSwissTeamRound(ctx);
    expect(engineCall.input).toBeDefined();
    const history = engineCall.input!.gameHistory;
    expect(history[0].some((game) => game.white === "T" || game.black === "T")).toBe(false);
    expect(history[1].find((game) => game.white === "T")).toEqual({ white: "T", black: "", result: 1 });
    expect(Object.fromEntries(engineCall.scores!)).toEqual({ A: 2, B: 1, C: 0.5, D: 0.5, T: 1 });
    // The late team is eligible (not marked withdrawn).
    expect(engineCall.input!.players.find((p) => p.id === "T")!.withdrawn).toBeFalsy();
  });

  const withByeWorth = (matchPointsForBye: number) =>
    ({ ...ctx, tournament: { ...ctx.tournament, matchPointsForBye } }) as unknown as RoundGenerationContext;

  const standingsMatchPoints = (matchPointsForBye: number) =>
    buildTeamContext(
      ["A", "B", "C", "D", "T"].map((id, i) => ({ id, name: id, shortName: null, startingRank: i + 1, averageRating: 0 })),
      COMPLETED.map((r) => ({ ...r, teamPairings: r.teamPairings.map((x) => ({ ...x, boardPairings: [] })) })),
      {
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        sortingDisplay: "NATIONAL_RATING",
        pointsForBye: 1,
        matchPointsForBye,
        boardCount: 4,
      },
    ).teamMatchPoints.get("T");

  // FINDING-16: standings and engine agree for every value of the setting
  // (2/1/0: 0 = a lost match, 1 = a drawn one, 2 = a won one).
  test.each([
    [0, 0, "-"],
    [1, 0.5, "="],
    [2, 1, "+"],
  ])("matchPointsForBye = %s: the standings and the engine count the bye the same", async (mp, engineScore) => {
    await generateSwissTeamRound(withByeWorth(mp));
    expect(engineCall.input!.gameHistory[1].find((game) => game.white === "T")).toEqual({ white: "T", black: "", result: engineScore });
    expect(engineCall.scores!.get("T")).toBe(engineScore);
    expect(standingsMatchPoints(mp)).toBe(mp);
  });
});
