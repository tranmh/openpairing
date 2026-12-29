import { describe, test, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

/**
 * Every exported kiosk snapshot builder on a TWO-STAGE pipeline, pinned as file
 * snapshots, plus the kiosk's own pipeline loader against
 * `loadPublicStagePipeline` on the same pipelines
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0). Since then the
 * kiosk shares the completed-rounds query and `pickActiveStage` with the public
 * pages, and `snapshots.ts` is split into one module per snapshot behind
 * `src/lib/kiosk/index.ts`; its loader stayed a thin adapter of its own
 * (`kiosk/stage-pipeline.ts`, no `rounds` column; open issues E17) rather than
 * `loadPublicStagePipeline`. These snapshots did not move.
 *
 * Pipelines (on the in-memory db of
 * `src/lib/stages/__tests__/helpers/pipeline-fixture.ts`):
 *  - individual: SWISS qualifier (rounds 1–2) → KNOCKOUT (round 3 done, 4 paired);
 *  - team: SWISS_TEAM qualifier (rounds 1–2) → KNOCKOUT_TEAM (round 3 done, 4 paired);
 *  - each also COMPLETED (round 4 done, both stages COMPLETED), the Endstand case.
 *
 * The score calculators are the recording fakes; the knockout calculators and
 * the stage engines (used for the bracket ranks and the Endstand) answer fixed
 * rankings.
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateTeamStandings,
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: vi.fn(async () => ({ entries: [{ playerId: "p2", rank: 1 }, { playerId: "p1", rank: 2 }] })),
  calculateTeamKoStandings: vi.fn(async () => ({ entries: [{ playerId: "t2", rank: 1 }, { playerId: "t1", rank: 2 }] })),
}));
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn((system: string) => ({
    isComplete: async () => true,
    rankStage: async () =>
      system.endsWith("_TEAM")
        ? [
            { rank: 1, teamId: "t2", score: 1, tiebreaks: [] },
            { rank: 2, teamId: "t1", score: 0, tiebreaks: [] },
            ...(system === "SWISS_TEAM" ? [{ rank: 3, teamId: "t3", score: 0, tiebreaks: [] }] : []),
          ]
        : [
            { rank: 1, playerId: "p2", score: 1, tiebreaks: [] },
            { rank: 2, playerId: "p1", score: 0, tiebreaks: [] },
            ...(system === "SWISS"
              ? [
                  { rank: 3, playerId: "p3", score: 0, tiebreaks: [] },
                  { rank: 4, playerId: "p4", score: 0, tiebreaks: [], withdrawn: true },
                ]
              : []),
          ],
  })),
}));

import { db } from "@/lib/db";
import {
  getCrosstableSnapshot,
  getKoBracketSnapshot,
  getLatestResultsSnapshot,
  getPairingsSnapshot,
  getStandingsSnapshot,
} from "@/lib/kiosk/snapshots";
import { loadPublicStagePipeline } from "@/lib/stages/public-surface";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import {
  PLAYERS,
  TEAMS,
  installPipeline,
  stage,
  type FakeRound,
  type FakeStage,
  type PipelineFixture,
} from "@/lib/stages/__tests__/helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

const META = {
  id: "t1",
  name: "Kiosk Pipeline",
  rounds: 4,
  koBracketFormat: null,
  koGrandFinalMode: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
  sortingDisplay: "NATIONAL_RATING",
  chess960: false,
  chess960Mode: null,
  chess960Sp: null,
  koTotalRounds: 2,
};

const NAMES: Record<string, string> = Object.fromEntries(
  [...PLAYERS, ...TEAMS].map((e) => [e.id, e.name]),
);

/** Games of each round: [round, board, white, black, result]. */
const GAMES: [number, number, string, string | null, string][] = [
  [1, 1, "p1", "p2", "WHITE_WIN"],
  [1, 2, "p3", "p4", "DRAW"],
  [2, 1, "p2", "p3", "BLACK_WIN"],
  [2, 2, "p4", null, "BYE"],
  [3, 1, "p1", "p2", "DRAW"],
  [4, 1, "p2", "p1", "NOT_PLAYED"],
];

/** Team matches: [round, home, away, homeScore, awayScore, boardResult]. */
const MATCHES: [number, string, string | null, number, number, string][] = [
  [1, "t1", "t2", 1.5, 0.5, "WHITE_WIN"],
  [1, "t3", null, 2, 0, "BYE"],
  [2, "t2", "t3", 1, 1, "DRAW"],
  [3, "t1", "t2", 1, 1, "DRAW"],
  [4, "t2", "t1", 0, 0, "NOT_PLAYED"],
];

function installGames(completed: boolean) {
  const isDone = (round: number) => round < 4 || completed;
  const at = (round: number, n: number) => new Date(Date.UTC(2026, 2, 10 + round, 10, n)).toISOString();
  const pairings = GAMES.map(([round, board, white, black, result]) => ({
    id: `g${round}-${board}`,
    roundId: `r${round}`,
    boardNumber: board,
    result: isDone(round) && result === "NOT_PLAYED" ? "WHITE_WIN" : result,
    chess960Sp: null,
    koMatchNumber: round >= 3 ? 1 : null,
    koBracketSlot: round >= 3 ? 0 : null,
    updatedAt: new Date(at(round, board)),
    whitePlayer: { id: white, name: NAMES[white], group: null },
    blackPlayer: black ? { id: black, name: NAMES[black], group: null } : null,
    round: { roundNumber: round },
  }));
  const teamPairings = MATCHES.map(([round, home, away, hs, as, result], i) => ({
    id: `m${round}-${i}`,
    roundId: `r${round}`,
    homeScore: isDone(round) && result === "NOT_PLAYED" ? 2 : hs,
    awayScore: as,
    isForfeit: false,
    koMatchNumber: round >= 3 ? 1 : null,
    koBracketSlot: round >= 3 ? 0 : null,
    updatedAt: new Date(at(round, i)),
    homeTeam: { id: home, name: NAMES[home] },
    awayTeam: away ? { id: away, name: NAMES[away] } : null,
    round: { roundNumber: round },
    boardPairings: [
      {
        id: `b${round}-${i}`,
        boardNumber: 1,
        result: isDone(round) && result === "NOT_PLAYED" ? "WHITE_WIN" : result,
        chess960Sp: null,
        whitePlayer: { name: "Board A" },
        blackPlayer: away ? { name: "Board B" } : null,
      },
    ],
  }));
  type Args = { where?: { roundId?: string; round?: unknown }; take?: number } | undefined;
  const byRoundOrFeed = <R extends { roundId: string; updatedAt: Date }>(rows: R[], played: (r: R) => boolean) =>
    async (args: Args) => {
      if (args?.where?.roundId) return rows.filter((r) => r.roundId === args.where!.roundId);
      // The latest-results feed: played rows, newest first.
      return rows
        .filter(played)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, args?.take ?? rows.length);
    };
  stub.pairing.findMany.mockImplementation(byRoundOrFeed(pairings, (p) => p.result !== "NOT_PLAYED"));
  stub.teamPairing.findMany.mockImplementation(
    byRoundOrFeed(teamPairings, (m) => m.boardPairings.some((b) => b.result !== "NOT_PLAYED")),
  );
}

function fixture(team: boolean, completed: boolean): PipelineFixture {
  const rounds: FakeRound[] = [
    { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
    { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
    { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
    { roundNumber: 4, status: completed ? "COMPLETED" : "PAIRED", stageId: "s1" },
  ];
  return {
    tournament: { ...META, type: team ? "SWISS_TEAM" : "SWISS" },
    stages: [
      stage({ id: "s0", index: 0, name: "Vorrunde", pairingSystem: team ? "SWISS_TEAM" : "SWISS", status: "COMPLETED" }),
      stage({
        id: "s1",
        index: 1,
        name: "Finale",
        pairingSystem: team ? "KNOCKOUT_TEAM" : "KNOCKOUT",
        status: completed ? "COMPLETED" : "ACTIVE",
        rounds: 0,
      }),
    ],
    rounds,
    slots: (team ? ["t1", "t2"] : ["p1", "p2"]).map((id, i) => ({
      stageId: "s1",
      seed: i + 1,
      playerId: team ? null : id,
      teamId: team ? id : null,
    })),
    groups: [],
    players: PLAYERS,
    teams: TEAMS,
  };
}

let restoreTime: () => void;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-15T12:00:00.000Z"));
  restoreTime = () => vi.useRealTimers();
});
afterAll(() => restoreTime());

beforeEach(() => {
  vi.clearAllMocks();
});

const VARIANTS = [
  ["individual", false, false],
  ["individual-completed", false, true],
  ["team", true, false],
  ["team-completed", true, true],
] as const;

describe.each(VARIANTS)("two-stage pipeline: %s", (name, team, completed) => {
  beforeEach(() => {
    installPipeline(stub, fixture(team, completed));
    installGames(completed);
  });

  test("every exported snapshot builder", async () => {
    const out = {
      standings: await getStandingsSnapshot("t1"),
      standingsUpToRound3: await getStandingsSnapshot("t1", 3),
      pairings: await getPairingsSnapshot("t1"),
      pairingsRound3: await getPairingsSnapshot("t1", 3),
      latestResults: await getLatestResultsSnapshot("t1", 3),
      crosstable: await getCrosstableSnapshot("t1"),
      koBracket: await getKoBracketSnapshot("t1"),
    };
    await expect(JSON.stringify(out, null, 2) + "\n").toMatchFileSnapshot(
      `./__snapshots__/two-stage-pipeline/${name}.json`,
    );
  });
});

describe("the kiosk's pipeline loader vs loadPublicStagePipeline", () => {
  /**
   * `loadKioskStages` (`kiosk/stage-pipeline.ts`) is a copy of
   * `loadPublicStagePipeline`. Read through a snapshot's additive fields it
   * agrees with the public loader today on every pipeline below: the same
   * stages (the kiosk names the system `system`), the same active stage. The
   * kiosk's round numbers (`status !== "PENDING"`) equal the public
   * `pairedRoundNumbers` (PAIRED / IN_PROGRESS / COMPLETED) because RoundStatus
   * has exactly those four values. Only the public loader carries
   * `plannedRounds` and `finalRankingAvailable`; the kiosk re-derives the latter
   * (terminal stage COMPLETED) in `loadKioskFinalRanking`.
   */
  const s = (id: string, index: number, status: FakeStage["status"]) =>
    stage({ id, index, status, name: `Stage ${index}` });
  const PIPELINES: [string, FakeStage[]][] = [
    ["no stage", []],
    ["one implicit stage", [s("s0", 0, "ACTIVE")]],
    ["all PENDING", [s("s0", 0, "PENDING"), s("s1", 1, "PENDING")]],
    ["one ACTIVE", [s("s0", 0, "COMPLETED"), s("s1", 1, "ACTIVE"), s("s2", 2, "PENDING")]],
    ["several ACTIVE", [s("s0", 0, "ACTIVE"), s("s1", 1, "ACTIVE")]],
    ["all COMPLETED", [s("s0", 0, "COMPLETED"), s("s1", 1, "COMPLETED")]],
  ];

  test.each(PIPELINES)("%s", async (_label, stages) => {
    installPipeline(stub, {
      ...fixture(false, false),
      stages,
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "IN_PROGRESS", stageId: "s1" },
        { roundNumber: 3, status: "PENDING", stageId: "s1" },
      ],
    });
    installGames(false);
    const kiosk = await getLatestResultsSnapshot("t1");
    const pub = await loadPublicStagePipeline("t1", db as never);

    if (!pub.multiStage) {
      expect(kiosk.stages).toBeUndefined();
      expect(kiosk.activeStageId).toBeUndefined();
      return;
    }
    expect(kiosk.stages).toEqual(
      pub.stages.map((p) => ({
        id: p.id,
        index: p.index,
        name: p.name,
        system: p.pairingSystem,
        status: p.status,
        isPlayoff: p.isPlayoff,
      })),
    );
    expect(kiosk.activeStageId).toBe(pub.activeStageId);
    const active = pub.stages.find((p) => p.id === pub.activeStageId)!;
    expect(kiosk.stageId).toBe(active.id);
    expect(kiosk.stageName).toBe(active.name);
  });

  test("a score stage's pairings: the public pairedRoundNumbers are the kiosk's available rounds", async () => {
    // The kiosk loader's own round numbers feed only the stage round labels; a
    // score stage's IN_STAGE label carries the GLOBAL round number (n: 3), so
    // they show in the bracket labels of the file snapshots above instead.
    const stages = [s("s0", 0, "COMPLETED"), stage({ id: "s1", index: 1, status: "ACTIVE", pairingSystem: "ROUND_ROBIN", name: "RR" })];
    installPipeline(stub, {
      ...fixture(false, false),
      stages,
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "COMPLETED", stageId: "s1" },
        { roundNumber: 3, status: "IN_PROGRESS", stageId: "s1" },
        { roundNumber: 4, status: "PENDING", stageId: "s1" },
      ],
    });
    installGames(false);
    const pub = await loadPublicStagePipeline("t1", db as never);
    expect(pub.stages[1].pairedRoundNumbers).toEqual([2, 3]);
    const snap = await getPairingsSnapshot("t1");
    expect("availableRounds" in snap ? snap.availableRounds.map((r) => r.roundNumber) : null).toEqual([2, 3]);
    expect(snap.stageRoundLabel).toMatchObject({ kind: "IN_STAGE" });
    expect(JSON.stringify(snap.stageRoundLabel)).toMatchInlineSnapshot(`"{"kind":"IN_STAGE","messageKey":"stages.roundLabel.inStage","params":{"n":3,"stage":"RR"}}"`);
  });
});

describe("team matches are listed in match order (behavioural twin of team-match-order-guard)", () => {
  /**
   * `src/lib/team/__tests__/team-match-order-guard.test.ts` scans the source of
   * `lib/kiosk/snapshots.ts` BY PATH (its allowance "recent-results feed" and its
   * list of named listing queries). The split of the module must move those
   * entries; these pins hold the behaviour meanwhile.
   */
  beforeEach(() => {
    installPipeline(stub, fixture(true, false));
    installGames(false);
  });

  const orderBys = () =>
    stub.teamPairing.findMany.mock.calls.map(([args]) => (args as { orderBy?: unknown }).orderBy);

  test("pairings snapshot: TEAM_MATCH_ORDER", async () => {
    await getPairingsSnapshot("t1");
    expect(orderBys()).toEqual([TEAM_MATCH_ORDER]);
  });

  test("ko-bracket snapshot: bracket slot, match number, then TEAM_MATCH_ORDER", async () => {
    await getKoBracketSnapshot("t1");
    expect(orderBys()).toEqual([
      [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }, ...TEAM_MATCH_ORDER],
      [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }, ...TEAM_MATCH_ORDER],
    ]);
  });

  test("latest-results feed: newest first, a tie by the later round, match and id (the guard's one allowance; finding 102)", async () => {
    await getLatestResultsSnapshot("t1");
    expect(orderBys()).toEqual([[{ updatedAt: "desc" }, { round: { roundNumber: "desc" } }, { matchNumber: "desc" }, { id: "desc" }]]);
  });
});
