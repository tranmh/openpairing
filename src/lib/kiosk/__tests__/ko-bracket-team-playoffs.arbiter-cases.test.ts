/**
 * The kiosk / public bracket (`getKoBracketSnapshot`, also behind
 * /public/tournaments/[slug]/bracket) of a team knockout with a third-place
 * match and level matches broken by tiebreak (D3.5,
 * docs/plans/arbiter-case-decisions.md), as spectators see it.
 *
 * Expected by hand (a SWISS_TEAM → KNOCKOUT_TEAM pipeline, 2 boards):
 * - R4 semi-finals A 1–1 D (level), B 2–0 C;
 * - R5 the Armageddon of slot 1: one team match, one board, A (home) White,
 *   drawn ½–½ — labelled as the semi-final's Armageddon;
 * - R6 final D–B, R7 the third-place match A–C, labelled THIRD_PLACE;
 * - every round carries its stored bracket position (type, index, tiebreak
 *   stage) for the view's label; matches show "home–away" scores and boards.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    broadcastGame: { findMany: vi.fn() },
    stage: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { getKoBracketSnapshot } from "@/lib/kiosk/snapshots";

const META = {
  id: "t1",
  name: "Cup",
  type: "SWISS_TEAM" as const,
  rounds: 3,
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
  sortingDisplay: "INTERNATIONAL_RATING",
  chess960: false,
  chess960Mode: "TOURNAMENT",
  chess960Sp: null,
  koTotalRounds: 2,
};

const ROUNDS = [
  { id: "r4", roundNumber: 4, status: "COMPLETED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null },
  { id: "r5", roundNumber: 5, status: "COMPLETED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: "ARMAGEDDON" },
  { id: "r6", roundNumber: 6, status: "PAIRED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null },
  { id: "r7", roundNumber: 7, status: "PAIRED", chess960Sp: null, koBracketType: "THIRD_PLACE", koRoundIndex: 0, koTiebreakStage: null },
];

const board = (n: number, white: string, black: string, result: string) => ({
  id: `b-${white}-${n}`,
  boardNumber: n,
  whitePlayer: { name: white },
  blackPlayer: { name: black },
  result,
  chess960Sp: null,
});
const tp = (slot: number, home: string, away: string, homeScore: number, awayScore: number, boards: ReturnType<typeof board>[]) => ({
  koMatchNumber: 1,
  koBracketSlot: slot,
  homeTeam: { name: home },
  awayTeam: { name: away },
  homeScore,
  awayScore,
  boardPairings: boards,
});

const MATCHES: Record<string, unknown[]> = {
  r4: [
    tp(1, "A", "D", 1, 1, [board(1, "A1", "D1", "WHITE_WIN"), board(2, "D2", "A2", "WHITE_WIN")]),
    tp(2, "B", "C", 2, 0, [board(1, "B1", "C1", "WHITE_WIN"), board(2, "C2", "B2", "BLACK_WIN")]),
  ],
  r5: [tp(1, "A", "D", 0.5, 0.5, [board(1, "A1", "D1", "DRAW")])],
  r6: [tp(1, "D", "B", 0, 0, [board(1, "D1", "B1", "NOT_PLAYED"), board(2, "B2", "D2", "NOT_PLAYED")])],
  r7: [tp(1, "A", "C", 0, 0, [board(1, "A1", "C1", "NOT_PLAYED"), board(2, "C2", "A2", "NOT_PLAYED")])],
};

const stageRow = (over: Record<string, unknown>) => ({
  id: "s0",
  index: 0,
  name: "Vorrunde",
  pairingSystem: "SWISS_TEAM",
  status: "COMPLETED",
  isPlayoff: false,
  roundsList: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.tournament.findUnique).mockResolvedValue(META as never);
  vi.mocked(db.broadcastGame.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageSlot.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageGroup.findMany).mockResolvedValue([] as never);
  vi.mocked(db.pairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.round.findMany).mockResolvedValue(ROUNDS as never);
  vi.mocked(db.teamPairing.findMany).mockImplementation((async (args: { where: { roundId: string } }) =>
    MATCHES[args.where.roundId] ?? []) as never);
});

describe("team bracket of a pipeline: third place and an Armageddon", () => {
  beforeEach(() => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({
        roundsList: [1, 2, 3].map((roundNumber) => ({ roundNumber, status: "COMPLETED" })),
      }),
      stageRow({
        id: "s1",
        index: 1,
        name: "K.-o.",
        pairingSystem: "KNOCKOUT_TEAM",
        status: "ACTIVE",
        roundsList: ROUNDS.map((r) => ({ roundNumber: r.roundNumber, status: r.status })),
      }),
    ] as never);
  });

  test("every round with its bracket position (semi-final, its Armageddon, final, third place)", async () => {
    const snap = await getKoBracketSnapshot("t1");
    expect(snap.stageId).toBe("s1");
    expect(snap.rounds.map((r) => [r.roundNumber, r.stageRoundLabel])).toEqual([
      [4, { kind: "BRACKET", round: { roundNumber: 4, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null }, totalRounds: 2 }],
      [5, { kind: "BRACKET", round: { roundNumber: 5, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: "ARMAGEDDON" }, totalRounds: 2 }],
      [6, { kind: "BRACKET", round: { roundNumber: 6, koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null }, totalRounds: 2 }],
      [7, { kind: "BRACKET", round: { roundNumber: 7, koBracketType: "THIRD_PLACE", koRoundIndex: 0, koTiebreakStage: null }, totalRounds: 2 }],
    ]);
  });

  test("the Armageddon: one match on one board, A White, ½–½", async () => {
    const snap = await getKoBracketSnapshot("t1");
    const arm = snap.rounds.find((r) => r.roundNumber === 5)!;
    expect(arm.matches).toHaveLength(1);
    expect(arm.matches[0]).toMatchObject({ bracketSlot: 1, whiteTeamName: "A", blackTeamName: "D", result: "0.5-0.5" });
    expect(arm.matches[0].boards).toEqual([
      expect.objectContaining({ boardNumber: 1, whitePlayerName: "A1", blackPlayerName: "D1", result: "DRAW" }),
    ]);
  });

  test("the final D–B and the third-place match A–C, both open", async () => {
    const snap = await getKoBracketSnapshot("t1");
    const names = (n: number) =>
      snap.rounds.find((r) => r.roundNumber === n)!.matches.map((m) => [m.whiteTeamName, m.blackTeamName, m.result]);
    expect(names(6)).toEqual([["D", "B", "0-0"]]);
    expect(names(7)).toEqual([["A", "C", "0-0"]]);
  });
});
