import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    // Team leagues (Phase 3): the match facts' round days and club venues (none).
    roundSchedule: { findMany: vi.fn(async () => []) },
    clubVenue: { findMany: vi.fn(async () => []) },
    broadcastGame: { findMany: vi.fn() },
    stage: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: vi.fn() }));
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings: vi.fn() }));
vi.mock("@/lib/wam/wam-calculator", () => ({ calculateWamStandings: vi.fn() }));
vi.mock("@/lib/reports/crosstable", () => ({
  buildCrosstableMatrix: vi.fn(() => "individual-matrix"),
  buildTeamCrosstableMatrix: vi.fn(() => "team-matrix"),
}));

// The bracket ranks of a knockout table (F-A8) have their own tests
// (src/lib/standings/__tests__/bracket-ranks.test.ts, the characterization).
vi.mock("@/lib/standings/bracket-ranks", () => ({
  loadBracketRanks: vi.fn(async () => null),
  rankRowsByBracket: vi.fn((rows: unknown[]) => rows),
}));

const rankStage = vi.fn();
const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn(() => ({ rankStage, isComplete })),
}));

import { db } from "@/lib/db";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import {
  getKoBracketSnapshot,
  getPairingsSnapshot,
  getStandingsSnapshot,
} from "@/lib/kiosk/snapshots";

/**
 * Stage awareness of the kiosk snapshots (Phase 10,
 * docs/plans/multi-stage-pipeline.md §Public/kiosk).
 *
 * Two things gate merge here, and the first is the important one:
 *
 *  1. **A single-stage tournament's snapshot is unchanged.** Not "mostly
 *     unchanged" — none of the new keys appear at all, so an old consumer sees
 *     literally the payload it saw before. `snapshots.test.ts` covers the payload
 *     itself; this file pins the absence of the additions.
 *  2. A pipeline's snapshot is scoped to the stage on show and carries `stages`,
 *     `activeStageId` and translation-free label data — never a rendered German
 *     string, because the kiosk client owns the translator.
 */

const META = {
  id: "t1",
  name: "Open",
  type: "SWISS" as const,
  rounds: 5,
  koBracketFormat: null,
  koGrandFinalMode: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
  sortingDisplay: "INTERNATIONAL_RATING",
  chess960: false,
  chess960Mode: "TOURNAMENT",
  chess960Sp: null,
  koTotalRounds: 2,
};

function stageRow(over: Record<string, unknown>) {
  return {
    id: "s0",
    index: 0,
    name: "Vorrunde",
    pairingSystem: "SWISS",
    status: "COMPLETED",
    isPlayoff: false,
    roundsList: [],
    ...over,
  };
}

/** Swiss qualifier (rounds 1–3, done) → knockout (rounds 4–5, running). */
const PIPELINE = [
  stageRow({
    id: "s0",
    index: 0,
    status: "COMPLETED",
    roundsList: [
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "COMPLETED" },
      { roundNumber: 3, status: "COMPLETED" },
    ],
  }),
  stageRow({
    id: "s1",
    index: 1,
    name: "Endrunde",
    pairingSystem: "KNOCKOUT",
    status: "ACTIVE",
    roundsList: [
      { roundNumber: 4, status: "COMPLETED" },
      { roundNumber: 5, status: "PAIRED" },
    ],
  }),
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.tournament.findUnique).mockResolvedValue(META as never);
  vi.mocked(db.round.findMany).mockResolvedValue([] as never);
  vi.mocked(db.player.findMany).mockResolvedValue([] as never);
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
  vi.mocked(db.pairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.teamPairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.broadcastGame.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stage.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageSlot.findMany).mockResolvedValue([] as never);
  vi.mocked(db.stageGroup.findMany).mockResolvedValue([] as never);
  vi.mocked(calculateStandings).mockResolvedValue({
    rows: [],
    tiebreakColumns: [],
  } as never);
  rankStage.mockResolvedValue([]);
  isComplete.mockResolvedValue(false);
});

describe("single-stage tournaments carry none of the new fields", () => {
  test.each([[[]], [[stageRow({})]]])(
    "standings snapshot with %j stage row(s)",
    async (stages) => {
      vi.mocked(db.stage.findMany).mockResolvedValue(stages as never);
      vi.mocked(db.round.findMany).mockResolvedValue([
        { roundNumber: 1 },
      ] as never);

      const snap = await getStandingsSnapshot("t1");
      for (const key of [
        "stages",
        "activeStageId",
        "stageId",
        "stageName",
        "stageRoundLabel",
        "finalRanking",
      ]) {
        expect(Object.keys(snap)).not.toContain(key);
      }
      // …and the calculator is still called with two arguments, i.e. no scope.
      expect(vi.mocked(calculateStandings).mock.calls[0]).toHaveLength(2);
    },
  );

  test("pairings snapshot: no stage keys, round query not stage-filtered", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([stageRow({})] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(Object.keys(snap)).not.toContain("stages");
    expect(snap.stageRoundLabel).toBeNull();
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toEqual({
      tournamentId: "t1",
    });
  });
});

describe("a pipeline is scoped to the stage on show", () => {
  beforeEach(() => {
    vi.mocked(db.stage.findMany).mockResolvedValue(PIPELINE as never);
  });

  test("standings: stages[], activeStageId and the stage's own rounds", async () => {
    vi.mocked(db.stageSlot.findMany).mockResolvedValue([
      { playerId: "p1", teamId: null },
      { playerId: "p2", teamId: null },
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([{ roundNumber: 4 }] as never);

    const snap = await getStandingsSnapshot("t1");

    expect(snap.stages).toEqual([
      { id: "s0", index: 0, name: "Vorrunde", system: "SWISS", status: "COMPLETED", isPlayoff: false },
      { id: "s1", index: 1, name: "Endrunde", system: "KNOCKOUT", status: "ACTIVE", isPlayoff: false },
    ]);
    expect(snap.activeStageId).toBe("s1");
    expect(snap.stageName).toBe("Endrunde");
    // Round query and calculator are both scoped: without the roster filter every
    // eliminated player would appear on 0 points.
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toMatchObject({
      stageId: "s1",
    });
    expect(vi.mocked(calculateStandings).mock.calls[0][2]).toEqual({
      stageId: "s1",
      entrantIds: ["p1", "p2"],
    });
  });

  test("standings: the STAGE decides team vs individual, not tournament.type", async () => {
    // A SWISS_TEAM tournament whose bracket stage is KNOCKOUT_TEAM, and a SWISS
    // tournament whose bracket stage is KNOCKOUT — `tournament.type` gets the second
    // case wrong for every round of the bracket.
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      ...META,
      type: "SWISS_TEAM",
    } as never);
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({ id: "s0", index: 0, pairingSystem: "SWISS_TEAM" }),
      stageRow({
        id: "s1",
        index: 1,
        pairingSystem: "KNOCKOUT_TEAM",
        status: "ACTIVE",
      }),
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([{ roundNumber: 4 }] as never);
    const { calculateTeamStandings } = await import("@/lib/tiebreak/team-calculator");
    vi.mocked(calculateTeamStandings).mockResolvedValue({
      rows: [],
      tiebreakColumns: [],
    } as never);

    const snap = await getStandingsSnapshot("t1");
    expect(snap.variant).toBe("team");
    expect(calculateTeamStandings).toHaveBeenCalled();
  });

  test("pairings: availableRounds holds only the active stage's rounds", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r4", roundNumber: 4, status: "COMPLETED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null },
      { id: "r5", roundNumber: 5, status: "PAIRED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant === "empty" || snap.variant === "wam") throw new Error("unreachable");
    expect(snap.availableRounds.map((r) => r.roundNumber)).toEqual([4, 5]);
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toMatchObject({
      stageId: "s1",
    });
  });

  test("pairings: the round label is translation-free BRACKET data, not a string", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r5", roundNumber: 5, status: "PAIRED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(snap.stageRoundLabel).toEqual({
      kind: "BRACKET",
      round: {
        roundNumber: 5,
        koBracketType: "WINNER",
        koRoundIndex: 1,
        koTiebreakStage: null,
      },
      totalRounds: 2,
    });
    // It has to survive a JSON round-trip: it travels inside the snapshot.
    expect(JSON.parse(JSON.stringify(snap.stageRoundLabel))).toEqual(
      snap.stageRoundLabel,
    );
  });

  test("pairings: a score stage gets IN_STAGE label data with the stage's name", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      { ...PIPELINE[0], status: "ACTIVE" },
      { ...PIPELINE[1], status: "PENDING" },
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r3", roundNumber: 3, status: "COMPLETED", chess960Sp: null, koBracketType: null, koRoundIndex: null, koTiebreakStage: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(snap.stageRoundLabel).toEqual({
      kind: "IN_STAGE",
      messageKey: "stages.roundLabel.inStage",
      params: { n: 3, stage: "Vorrunde" },
    });
  });

  test("an empty pairings snapshot still carries the pipeline (so tabs render)", async () => {
    vi.mocked(db.round.findMany).mockResolvedValue([] as never);
    const snap = await getPairingsSnapshot("t1");
    expect(snap.variant).toBe("empty");
    expect(snap.stages).toHaveLength(2);
    expect(snap.activeStageId).toBe("s1");
  });
});

describe("ko-bracket snapshot picks the bracket STAGE", () => {
  test("the active stage when it is a bracket", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue(PIPELINE as never);
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r4", roundNumber: 4, status: "COMPLETED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null },
    ] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toMatchObject({
      stageId: "s1",
    });
    expect(snap.stageId).toBe("s1");
    expect(snap.rounds[0].stageRoundLabel).toMatchObject({ kind: "BRACKET" });
  });

  test("the LAST bracket stage when the active stage is not one", async () => {
    // A finished knockout followed by a running Stichkampf/placement stage: the
    // bracket is still the picture worth showing.
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({ id: "s0", index: 0, pairingSystem: "SWISS" }),
      stageRow({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
      stageRow({
        id: "s2",
        index: 2,
        pairingSystem: "PLACEMENT_BRACKET",
        status: "ACTIVE",
      }),
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toMatchObject({
      stageId: "s1",
    });
    expect(snap.stageId).toBe("s1");
  });

  test("a team bracket inside a SWISS_TEAM pipeline reads TeamPairing, not Pairing", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      ...META,
      type: "SWISS_TEAM",
    } as never);
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({ id: "s0", index: 0, pairingSystem: "SWISS_TEAM" }),
      stageRow({
        id: "s1",
        index: 1,
        pairingSystem: "KNOCKOUT_TEAM",
        status: "ACTIVE",
      }),
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([
      { id: "r4", roundNumber: 4, status: "PAIRED", chess960Sp: null, koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null },
    ] as never);

    await getKoBracketSnapshot("t1");
    // `t.type === "KNOCKOUT_TEAM"` would be false here and the individual branch
    // would find no matches at all.
    expect(db.teamPairing.findMany).toHaveBeenCalled();
    expect(db.pairing.findMany).not.toHaveBeenCalled();
  });

  // Phase 3 (docs/plans/arbiter-flexibility.md): a Swiss converted to knockout whose
  // cut is not decided yet — stage 0 still ACTIVE, the appended knockout PENDING.
  // The bracket reads the knockout stage's rounds (none yet), never the Swiss's.
  test("a conversion to knockout with the transition pending: the PENDING bracket stage, not stage 0", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({
        id: "s0",
        index: 0,
        pairingSystem: "SWISS",
        status: "ACTIVE",
        roundsList: [
          { roundNumber: 1, status: "COMPLETED" },
          { roundNumber: 2, status: "COMPLETED" },
        ],
      }),
      stageRow({ id: "s1", index: 1, name: "K.-o.", pairingSystem: "KNOCKOUT", status: "PENDING" }),
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toEqual({
      tournamentId: "t1",
      stageId: "s1",
    });
    expect(snap.stageId).toBe("s1");
    expect(snap.rounds).toEqual([]);
  });

  test("a classic knockout is untouched: no stage keys, no stage filter", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      ...META,
      type: "KNOCKOUT",
    } as never);
    vi.mocked(db.stage.findMany).mockResolvedValue([
      stageRow({ pairingSystem: "KNOCKOUT" }),
    ] as never);
    vi.mocked(db.round.findMany).mockResolvedValue([] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(Object.keys(snap)).not.toContain("stages");
    expect(vi.mocked(db.round.findMany).mock.calls[0][0]!.where).toEqual({
      tournamentId: "t1",
    });
  });
});

describe("the Endstand only appears once the terminal stage is COMPLETED", () => {
  const completed = [
    { ...PIPELINE[0] },
    { ...PIPELINE[1], status: "COMPLETED" },
  ];

  test("an unfinished pipeline sends no finalRanking at all", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue(PIPELINE as never);
    vi.mocked(db.round.findMany).mockResolvedValue([{ roundNumber: 4 }] as never);
    const snap = await getStandingsSnapshot("t1");
    // Absent, not empty: "not final yet" must be indistinguishable from "no
    // pipeline", so no consumer can accidentally publish a provisional table.
    expect(Object.keys(snap)).not.toContain("finalRanking");
  });

  test("a completed pipeline sends rank, name and exit stage per row", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue(completed as never);
    vi.mocked(db.round.findMany).mockResolvedValue([{ roundNumber: 4 }] as never);
    vi.mocked(db.player.findMany).mockResolvedValue([
      { id: "p1", name: "Anna" },
      { id: "p2", name: "Bernd" },
    ] as never);
    rankStage.mockImplementation(async (ctx: { stage: { id: string } }) =>
      ctx.stage.id === "s1"
        ? [
            { playerId: "p1", rank: 1, score: 0, tiebreaks: [] },
            { playerId: "p2", rank: 2, score: 0, tiebreaks: [] },
          ]
        : [
            { playerId: "p1", rank: 1, score: 3, tiebreaks: [] },
            { playerId: "p2", rank: 2, score: 2, tiebreaks: [] },
          ],
    );

    const snap = await getStandingsSnapshot("t1");
    expect(snap.finalRanking).toEqual([
      { rank: 1, entrantId: "p1", name: "Anna", exitStageName: "Endrunde" },
      { rank: 2, entrantId: "p2", name: "Bernd", exitStageName: "Endrunde" },
    ]);
  });

  test("a stage whose ranking blows up does not take the screen down", async () => {
    vi.mocked(db.stage.findMany).mockResolvedValue(completed as never);
    vi.mocked(db.round.findMany).mockResolvedValue([{ roundNumber: 4 }] as never);
    const { StageError } = await import("@/lib/stages/types");
    rankStage.mockImplementation(async (ctx: { stage: { id: string } }) => {
      if (ctx.stage.id === "s1") {
        throw new StageError("EMPTY_ROSTER", "reverted transition");
      }
      return [{ playerId: "p1", rank: 1, score: 3, tiebreaks: [] }];
    });

    const snap = await getStandingsSnapshot("t1");
    expect(snap.finalRanking).toEqual([
      { rank: 1, entrantId: "p1", name: "p1", exitStageName: "Vorrunde" },
    ]);
  });
});
