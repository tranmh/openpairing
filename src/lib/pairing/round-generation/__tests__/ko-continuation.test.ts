/**
 * loadKoContinuationBlock — the KO_MANUAL_LAYOUT block the knockout
 * generators and the readiness panel answer for a bracket with rounds made by
 * hand (docs/plans/arbiter-flexibility.md, Phase 2). The pure invariant is
 * pinned in src/lib/knockout/__tests__/manual-continuation.test.ts; this file
 * pins the reading of the rounds: chains, manual tie resolutions, team rows,
 * and that an automatic bracket is never judged.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const roundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
  },
}));

import { loadKoContinuationBlock } from "../ko-continuation";

type Game = [white: string, black: string | null, result: string, slot: number, game?: number];

function round(
  roundNumber: number,
  games: Game[],
  opts: { side?: string; index?: number; status?: string; manual?: boolean; tiebreak?: string; parent?: number; resolutions?: unknown } = {},
) {
  return {
    roundNumber,
    status: opts.status ?? "COMPLETED",
    koBracketType: opts.side ?? "WINNER",
    koRoundIndex: opts.index ?? 0,
    koTiebreakStage: opts.tiebreak ?? null,
    koParentRoundNumber: opts.parent ?? null,
    koManualResolutions: opts.resolutions ?? null,
    pairings: games.map(([w, b, result, slot, game]) => ({
      whitePlayerId: w,
      blackPlayerId: b,
      result,
      koBracketSlot: slot,
      koMatchNumber: game ?? 1,
      isManual: opts.manual ?? false,
    })),
    teamPairings: [],
  };
}

const R1 = round(1, [
  ["p1", "p8", "WHITE_WIN", 1],
  ["p4", "p5", "WHITE_WIN", 2],
  ["p2", "p7", "WHITE_WIN", 3],
  ["p3", "p6", "WHITE_WIN", 4],
]);

const ARGS = { tournamentId: "t1", stageId: "s1", team: false, doubleElim: false, koTotalRounds: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  playerFindMany.mockResolvedValue(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => ({ id })));
});

describe("single elimination", () => {
  test("an automatic bracket is never judged", async () => {
    roundFindMany.mockResolvedValue([R1, round(2, [["p1", "p4", "WHITE_WIN", 1]], { index: 1 })]);
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("a hand-made round with every survivor: advancement continues", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p2", "WHITE_WIN", 1], ["p4", "p3", "BLACK_WIN", 2]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
  });

  test("a survivor left out of the hand-made round → KO_MANUAL_LAYOUT (missing)", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p2", "WHITE_WIN", 1], ["p4", null, "BYE", 2]], { index: 1, manual: true }),
    ]);
    const block = await loadKoContinuationBlock(ARGS);
    expect(block).toMatchObject({
      code: "KO_MANUAL_LAYOUT",
      error: { ns: "tournamentApi", key: "koManualLayoutNotAdvanceable", params: { roundNumber: 2 } },
      params: { roundNumber: 2, kind: "missing", count: 1, found: 0 },
    });
    expect(block?.extra).toEqual({ layoutIssue: { kind: "missing", roundNumber: 2, participantIds: ["p3"] } });
  });

  test("three matches by hand → KO_MANUAL_LAYOUT (slots)", async () => {
    roundFindMany.mockResolvedValue([
      round(1, [
        ["p1", "p2", "WHITE_WIN", 1],
        ["p3", "p4", "WHITE_WIN", 2],
        ["p5", "p6", "WHITE_WIN", 3],
      ], { manual: true }),
    ]);
    playerFindMany.mockResolvedValue(["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => ({ id })));
    expect(await loadKoContinuationBlock(ARGS)).toMatchObject({ params: { kind: "slots", found: 3 } });
  });

  test("a tiebreak chain and a stored manual resolution decide the match", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p2", "DRAW", 1], ["p4", "p3", "BLACK_WIN", 2]], { index: 1, manual: true }),
      // The tiebreak sub-round is level too; the arbiter picked p2.
      round(3, [["p1", "p2", "DRAW", 1]], {
        index: 1,
        tiebreak: "RAPID",
        parent: 2,
        resolutions: [{ slotNumber: 1, winnerId: "p2" }],
      }),
    ]);
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
  });

  test("a level match is left to KO_MATCH_TIED", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p2", "DRAW", 1], ["p4", null, "BYE", 2]], { index: 1, manual: true }),
    ]);
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
  });

  test("an open hand-made round is not judged yet (only completed rounds count)", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p2", "NOT_PLAYED", 1]], { index: 1, manual: true, status: "PAIRED" }),
    ]);
    // Latest completed winner round is R1: its four winners are all there.
    expect(await loadKoContinuationBlock(ARGS)).toBeNull();
  });
});

describe("double elimination", () => {
  test("a hand-made loser round that forgets a once-beaten player", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p4", "WHITE_WIN", 1], ["p2", "p3", "WHITE_WIN", 2]], { index: 1 }),
      // L0 made by hand with only two of the four first-round losers.
      round(3, [["p8", "p5", "WHITE_WIN", 1]], { side: "LOSER", index: 0, manual: true }),
    ]);
    const block = await loadKoContinuationBlock({ ...ARGS, doubleElim: true });
    expect(block?.params).toMatchObject({ kind: "missing", count: 2 });
    expect((block?.extra as { layoutIssue: { participantIds: string[] } }).layoutIssue.participantIds.sort()).toEqual([
      "p6",
      "p7",
    ]);
  });

  test("a hand-made loser round with all of them: the dispatcher can continue", async () => {
    roundFindMany.mockResolvedValue([
      R1,
      round(2, [["p1", "p4", "WHITE_WIN", 1], ["p2", "p3", "WHITE_WIN", 2]], { index: 1 }),
      round(3, [["p8", "p5", "WHITE_WIN", 1], ["p7", "p6", "WHITE_WIN", 2]], { side: "LOSER", index: 0, manual: true }),
    ]);
    expect(await loadKoContinuationBlock({ ...ARGS, doubleElim: true })).toBeNull();
  });
});

describe("team knockout", () => {
  test("reads team matches and active teams", async () => {
    roundFindMany.mockResolvedValue([
      {
        ...round(1, []),
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 0, koBracketSlot: 1, koMatchNumber: 1, isManual: true },
          { homeTeamId: "C", awayTeamId: "D", homeScore: 1, awayScore: 1, koBracketSlot: 2, koMatchNumber: 1, isManual: true },
          { homeTeamId: "E", awayTeamId: "F", homeScore: 2, awayScore: 0, koBracketSlot: 3, koMatchNumber: 1, isManual: true },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue(["A", "B", "C", "D", "E", "F"].map((id) => ({ id })));
    // C–D is level: the tie is reported first.
    expect(await loadKoContinuationBlock({ ...ARGS, team: true })).toBeNull();
  });

  test("three decided team matches cannot be paired on", async () => {
    roundFindMany.mockResolvedValue([
      {
        ...round(1, []),
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B", homeScore: 2, awayScore: 0, koBracketSlot: 1, koMatchNumber: 1, isManual: true },
          { homeTeamId: "C", awayTeamId: "D", homeScore: 2, awayScore: 0, koBracketSlot: 2, koMatchNumber: 1, isManual: true },
          { homeTeamId: "E", awayTeamId: "F", homeScore: 2, awayScore: 0, koBracketSlot: 3, koMatchNumber: 1, isManual: true },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue(["A", "B", "C", "D", "E", "F"].map((id) => ({ id })));
    expect(await loadKoContinuationBlock({ ...ARGS, team: true })).toMatchObject({ params: { kind: "slots", found: 3 } });
  });
});
