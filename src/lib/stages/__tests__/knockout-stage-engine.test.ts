import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Knockout stage engine. `rankStage` must reproduce what `calculateKoStandings`
 * produces (`buildBracketRanking`: every entrant, the players still in at rank
 * 1, the eliminated by their bracket round) while scoping the round query to
 * the stage. `isComplete` answers "bracket decided", which is NOT a round count.
 *
 * The knockout library itself is NOT mocked — these assertions are only worth
 * something if the real elimination/ranking code runs.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { getStageEngine } from "@/lib/stages/registry";
import { StageError } from "@/lib/stages/types";
import type { StageContext } from "@/lib/stages/types";

type Pairing = {
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
};

type RoundRow = {
  roundNumber: number;
  status?: string;
  koBracketType?: string;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings?: Pairing[];
  teamPairings?: unknown[];
};

function match(
  slot: number,
  white: string,
  black: string,
  result: string,
): Pairing {
  return {
    koBracketSlot: slot,
    koMatchNumber: 1,
    whitePlayerId: white,
    blackPlayerId: black,
    result,
  };
}

function round(
  roundNumber: number,
  koRoundIndex: number,
  pairings: Pairing[],
  extra: Partial<RoundRow> = {},
): RoundRow {
  return {
    roundNumber,
    status: "COMPLETED",
    koBracketType: "WINNER",
    koRoundIndex,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings,
    ...extra,
  };
}

/**
 * 4-player single-elim bracket: R1 A>B, D>C; R2 A>D. koTotalRounds = 2.
 */
const SINGLE_ELIM_ROUNDS: RoundRow[] = [
  round(1, 0, [match(1, "A", "B", "WHITE_WIN"), match(2, "C", "D", "BLACK_WIN")]),
  round(2, 1, [match(1, "A", "D", "WHITE_WIN")]),
];

function ctx(opts: {
  rounds?: RoundRow[];
  status?: string;
  koTotalRounds?: number | null;
  koBracketFormat?: string;
  koGrandFinalMode?: string | null;
  finalStage?: { koBracketType: string } | null;
  system?: "KNOCKOUT" | "KNOCKOUT_TEAM";
  stageStatus?: string;
  /** Withdrawn players / teams (`active: false`). */
  withdrawn?: string[];
}): { ctx: StageContext; findMany: ReturnType<typeof vi.fn> } {
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
    const rows = opts.rounds ?? [];
    return where.status === "COMPLETED"
      ? rows.filter((r) => r.status === "COMPLETED")
      : rows;
  });
  const findFirst = vi.fn().mockResolvedValue(opts.finalStage ?? null);

  return {
    findMany,
    ctx: {
      tournament: {
        id: "t1",
        status: opts.status ?? "IN_PROGRESS",
        koTotalRounds:
          opts.koTotalRounds === undefined ? 2 : opts.koTotalRounds,
        koBracketFormat: opts.koBracketFormat ?? "SINGLE_ELIMINATION",
        koGrandFinalMode: opts.koGrandFinalMode ?? null,
      } as never,
      stage: { id: "s1", rounds: 0, status: opts.stageStatus ?? "ACTIVE" } as never,
      slots: [],
      db: {
        round: { findMany, findFirst, count: vi.fn() },
        player: { findMany: vi.fn(async () => (opts.withdrawn ?? []).map((id) => ({ id }))) },
        team: { findMany: vi.fn(async () => (opts.withdrawn ?? []).map((id) => ({ id }))) },
      } as never,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isComplete — single elimination", () => {
  test("true when the tournament is already flagged COMPLETED (route is the authority)", async () => {
    const { ctx: c } = ctx({ rounds: [], status: "COMPLETED" });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(true);
  });

  test("true when the final round is completed and produced a winner", async () => {
    const { ctx: c } = ctx({ rounds: SINGLE_ELIM_ROUNDS, koTotalRounds: 2 });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(true);
  });

  test("true when the rounds route marked the stage COMPLETED — a bracket decided by withdrawals before its final (F-A7)", async () => {
    const { ctx: c } = ctx({ rounds: [SINGLE_ELIM_ROUNDS[0]], koTotalRounds: 2, stageStatus: "COMPLETED" });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(true);
  });

  test("false while only the first bracket round is played", async () => {
    const { ctx: c } = ctx({
      rounds: [SINGLE_ELIM_ROUNDS[0]],
      koTotalRounds: 2,
    });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(false);
  });

  test("false when no completed bracket round exists", async () => {
    const { ctx: c } = ctx({ rounds: [], koTotalRounds: 2 });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(false);
  });

  test("false when the bracket size is unknown (koTotalRounds unset)", async () => {
    const { ctx: c } = ctx({ rounds: SINGLE_ELIM_ROUNDS, koTotalRounds: null });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(false);
  });

  test("scopes the round query to the stage", async () => {
    const { ctx: c, findMany } = ctx({ rounds: SINGLE_ELIM_ROUNDS });
    await getStageEngine("KNOCKOUT").isComplete(c);
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      tournamentId: "t1",
      stageId: "s1",
      koBracketType: "WINNER",
      status: "COMPLETED",
    });
  });
});

describe("isComplete — double elimination", () => {
  test("a played GRAND_FINAL_RESET decides the bracket", async () => {
    const { ctx: c } = ctx({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGrandFinalMode: "BRACKET_RESET",
      finalStage: { koBracketType: "GRAND_FINAL_RESET" },
    });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(true);
  });

  test("a completed grand final in SINGLE_FINAL mode decides the bracket", async () => {
    const { ctx: c } = ctx({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGrandFinalMode: "SINGLE_FINAL",
      finalStage: { koBracketType: "GRAND_FINAL" },
    });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(true);
  });

  test("BRACKET_RESET mode with only a grand final played is NOT assumed decided", async () => {
    // GF1 may still spawn a reset round; reporting "complete" here could cut a
    // stage short. Conservative false until the route flags the tournament.
    const { ctx: c } = ctx({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGrandFinalMode: "BRACKET_RESET",
      finalStage: { koBracketType: "GRAND_FINAL" },
    });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(false);
  });

  test("no completed final stage at all → false", async () => {
    const { ctx: c } = ctx({
      koBracketFormat: "DOUBLE_ELIMINATION",
      finalStage: null,
    });
    expect(await getStageEngine("KNOCKOUT").isComplete(c)).toBe(false);
  });
});

describe("rankStage — individual", () => {
  test("decided bracket ranks champion 1, finalist 2, semi-finalists 3", async () => {
    const { ctx: c } = ctx({
      rounds: SINGLE_ELIM_ROUNDS,
      status: "COMPLETED",
    });
    const ranking = await getStageEngine("KNOCKOUT").rankStage(c);
    expect(ranking.map((e) => [e.playerId, e.rank])).toEqual([
      ["A", 1],
      ["D", 2],
      ["B", 3],
      ["C", 3],
    ]);
    expect(ranking.every((e) => e.score === 0 && e.tiebreaks.length === 0)).toBe(
      true,
    );
  });

  test("undecided bracket lists every entrant: the two still in share rank 1 (FINDING-30, mirrors calculateKoStandings)", async () => {
    const { ctx: c } = ctx({
      rounds: [SINGLE_ELIM_ROUNDS[0]],
      koTotalRounds: 2,
      status: "IN_PROGRESS",
    });
    const ranking = await getStageEngine("KNOCKOUT").rankStage(c);
    expect(ranking.map((e) => [e.playerId, e.rank])).toEqual([
      ["A", 1],
      ["D", 1],
      ["B", 3],
      ["C", 3],
    ]);
  });

  test("a finalist withdrawn before the final is second behind the other (F-A7)", async () => {
    const { ctx: c } = ctx({
      rounds: [SINGLE_ELIM_ROUNDS[0]],
      koTotalRounds: 2,
      stageStatus: "COMPLETED",
      withdrawn: ["D"],
    });
    const ranking = await getStageEngine("KNOCKOUT").rankStage(c);
    expect(ranking.map((e) => [e.playerId, e.rank])).toEqual([
      ["A", 1],
      ["D", 2],
      ["B", 3],
      ["C", 3],
    ]);
  });

  test("ranking reads ALL stage rounds of every bracket type, not only completed ones", async () => {
    const { ctx: c, findMany } = ctx({ rounds: SINGLE_ELIM_ROUNDS });
    await getStageEngine("KNOCKOUT").rankStage(c);
    const rankingCall = findMany.mock.calls.find(
      (call) => call[0].where.status === undefined,
    );
    expect(rankingCall).toBeDefined();
    expect(rankingCall![0].where).toEqual({ tournamentId: "t1", stageId: "s1" });
  });
});

describe("rankStage — team", () => {
  test("maps entries onto teamId", async () => {
    const teamRound = (
      roundNumber: number,
      koRoundIndex: number,
      teamPairings: unknown[],
    ): RoundRow => ({
      roundNumber,
      status: "COMPLETED",
      koBracketType: "WINNER",
      koRoundIndex,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      teamPairings,
    });

    const { ctx: c } = ctx({
      system: "KNOCKOUT_TEAM",
      status: "COMPLETED",
      koTotalRounds: 1,
      rounds: [
        teamRound(1, 0, [
          {
            koBracketSlot: 1,
            koMatchNumber: 1,
            homeTeamId: "H",
            awayTeamId: "A",
            homeScore: 3,
            awayScore: 1,
          },
        ]),
      ],
    });

    const ranking = await getStageEngine("KNOCKOUT_TEAM").rankStage(c);
    expect(ranking.map((e) => [e.teamId, e.rank])).toEqual([
      ["H", 1],
      ["A", 2],
    ]);
    expect(ranking.every((e) => e.playerId === undefined)).toBe(true);
  });
});

describe("generateNextRound — deliberately not extracted in Phase 2", () => {
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)(
    "%s throws StageError NOT_IMPLEMENTED",
    async (system) => {
      const { ctx: c } = ctx({});
      await expect(getStageEngine(system).generateNextRound(c)).rejects.toBeInstanceOf(
        StageError,
      );
    },
  );
});
