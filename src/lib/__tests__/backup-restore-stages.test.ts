/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Stage pipeline round-trip through backup + restore.
 *
 * Before this, `buildBackupJson` captured no Stage/StageGroup/StageSlot rows and
 * `TOURNAMENT_CHILD_MODELS` did not delete them, so a restore left the OLD stage
 * rows in place and recreated every Round with `stageId = NULL`. The result was a
 * tournament whose rounds belonged to no stage and whose stage rosters described
 * players that no longer existed — i.e. a silently destroyed pipeline.
 *
 * What is pinned here:
 *  - the export carries stages, their groups, their frozen roster (by
 *    startingRank, the backup format's stable entrant key) and each round's stage;
 *  - the restore recreates them in dependency order (stages before rounds and
 *    slots; slots after players/teams) and remaps every id;
 *  - `Round.stageId` points at the RESTORED stage;
 *  - a legacy backup with no `stages` key still restores, and the implicit stage
 *    self-heal stamps its rounds afterwards.
 */

vi.mock("@/lib/score-sheets/relink", () => ({ readPlayersToRelink: async () => [], relinkPlayers: async () => undefined }));
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  })),
  requireConfigPermission: vi.fn(async () => null),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

// The snapshot the restore takes first (restore-safety-backup.test.ts) is not
// what this suite is about; the real stage builders stay.
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createRestoreSafetyBackup: vi.fn(async () => "safety-backup"),
}));

const ensureImplicitStage = vi.fn(async (_t: unknown) => null);
vi.mock("@/lib/stages/ensure-stage", () => ({
  ensureImplicitStage: (t: unknown) => ensureImplicitStage(t),
}));

const mockTournamentFindUnique = vi.fn();
const deleteManyCalls: string[] = [];
/** Rows each model's `createMany` received (the restore writes in batches). */
const created: Record<string, Array<Record<string, unknown>>> = {};

/**
 * Every delegate is a LAZY wrapper around the spies above: `vi.mock` is hoisted,
 * and this file imports `../backup` statically (which imports `@/lib/db`), so the
 * factory runs before the const initializers. Referencing the spies inside arrow
 * functions defers that to call time.
 */
vi.mock("@/lib/db", () => {
  function deleter(model: string) {
    return async () => {
      deleteManyCalls.push(model);
      return { count: 0 };
    };
  }
  function recorder(model: string) {
    return async (args: { data: Array<Record<string, unknown>> }) => {
      (created[model] ??= []).push(...args.data);
      return { count: args.data.length };
    };
  }
  const writable = [
    "subgroup", "player", "team", "teamMember", "stage", "stageGroup", "stageSlot", "round",
    "pairing", "teamPairing", "boardPairing", "excludedRound", "registration", "teamRegistration",
    "checkIn", "tiebreakConfig", "categoryConfig", "roundSchedule", "reportLayout", "forbiddenPair",
    "prizeConfig", "magicLinkToken",
  ];
  const models: Record<string, unknown> = Object.fromEntries(
    writable.map((m) => [m, { createMany: recorder(m), deleteMany: deleter(m) }]),
  );
  models.tournament = {
    update: async () => ({}),
    findUnique: (...a: unknown[]) => mockTournamentFindUnique(...a),
  };
  models.tournamentAuditEvent = { create: async () => ({}) };
  // lockTournamentRounds, the restore's first statement.
  models.$queryRaw = async () => [];
  return {
    db: {
      ...models,
      $transaction: async (cb: unknown) => {
        if (typeof cb !== "function") return cb;
        return (cb as (tx: unknown) => Promise<unknown>)(models);
      },
    },
  };
});

import { buildBackupJson, TOURNAMENT_CHILD_MODELS } from "../backup";
import { backupSchema } from "../validations/backup";

const TOP_K_4 = {
  kind: "TOP_K",
  k: 4,
  seeding: "PRESERVE_RANK",
  tieAtCut: "TIEBREAK",
};

/** Swiss (2 groups) → KO pipeline, 4 players, 1 played round in stage 0. */
function pipelineTournamentRow() {
  const players = [1, 2, 3, 4].map((rank) => ({
    id: `pl-${rank}`,
    startingRank: rank,
    name: `P${rank}`,
    title: null,
    ratingNational: 1500,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group: null,
    type: null,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: null,
    active: true,
  }));

  return {
    id: "t-1",
    // The restore route reads the target's counts (RESTORE_OTHER_TOURNAMENT).
    _count: { players: 4, roundsList: 2 },
    name: "Pipeline Open",
    type: "SWISS",
    dateFrom: new Date("2026-04-04T00:00:00.000Z"),
    status: "IN_PROGRESS",
    rounds: 5,
    ratedFide: false,
    ratedNational: true,
    pointsForBye: 1,
    timeControlType: "STANDARD",
    players,
    teams: [],
    roundsList: [
      {
        roundNumber: 1,
        status: "COMPLETED",
        stageId: "old-stage-0",
        koBracketType: null,
        koRoundIndex: null,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        chess960Sp: null,
        pairings: [],
        teamPairings: [],
      },
      {
        roundNumber: 2,
        status: "PAIRED",
        stageId: "old-stage-1",
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: null,
        koParentRoundNumber: null,
        koManualResolutions: null,
        chess960Sp: null,
        pairings: [],
        teamPairings: [],
      },
    ],
    stages: [
      {
        id: "old-stage-0",
        index: 0,
        name: "Vorrunde",
        pairingSystem: "ROUND_ROBIN",
        status: "COMPLETED",
        rounds: 3,
        config: { pairingSystem: "ROUND_ROBIN" },
        transitionRule: TOP_K_4,
        isPlayoff: false,
        parentStageId: null,
        groups: [
          { id: "old-g0", index: 0, label: "Gruppe 1" },
          { id: "old-g1", index: 1, label: "Gruppe 2" },
        ],
        slots: [
          { seed: 1, entryRank: null, groupId: "old-g0", playerId: "pl-1", teamId: null },
          { seed: 2, entryRank: null, groupId: "old-g1", playerId: "pl-2", teamId: null },
          { seed: 3, entryRank: null, groupId: "old-g0", playerId: "pl-3", teamId: null },
          { seed: 4, entryRank: null, groupId: "old-g1", playerId: "pl-4", teamId: null },
        ],
      },
      {
        id: "old-stage-1",
        index: 1,
        name: "K.o.",
        pairingSystem: "KNOCKOUT",
        status: "ACTIVE",
        rounds: 0,
        config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
        transitionRule: null,
        isPlayoff: false,
        parentStageId: null,
        groups: [],
        slots: [
          { seed: 1, entryRank: 1, groupId: null, playerId: "pl-2", teamId: null },
          { seed: 2, entryRank: 2, groupId: null, playerId: "pl-1", teamId: null },
        ],
      },
    ],
    tiebreakConfigs: [],
    categoryConfigs: [],
    roundSchedules: [],
    reportLayouts: [],
    forbiddenPairs: [],
    prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function createdStages(): Array<Record<string, unknown>> {
  return created.stage ?? [];
}
function createdSlots(): Array<Record<string, unknown>> {
  return created.stageSlot ?? [];
}
function createdRounds(): Array<Record<string, unknown>> {
  return created.round ?? [];
}
/** The restored id of a row of `model` whose `key` is `value`. */
function idOf(model: string, key: string, value: unknown): unknown {
  return (created[model] ?? []).find((r) => r[key] === value)?.id;
}

async function restore(backup: unknown) {
  const { POST } = await import("@/app/api/tournaments/[id]/restore/route");
  return POST({ json: async () => backup } as Request, {
    params: Promise.resolve({ id: "t-1" }),
  }) as unknown as Promise<{ body: unknown; status: number }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  deleteManyCalls.length = 0;
  for (const k of Object.keys(created)) delete created[k];
  mockTournamentFindUnique.mockResolvedValue(pipelineTournamentRow());
});

describe("buildBackupJson — stage pipeline", () => {
  test("exports every stage with its config, rule, groups and roster", async () => {
    const backup = (await buildBackupJson("t-1")) as Record<string, unknown>;
    const stages = backup.stages as Array<Record<string, unknown>>;

    expect(stages).toHaveLength(2);
    expect(stages[0]).toMatchObject({
      index: 0,
      name: "Vorrunde",
      pairingSystem: "ROUND_ROBIN",
      status: "COMPLETED",
      rounds: 3,
      transitionRule: TOP_K_4,
      isPlayoff: false,
      parentStageIndex: null,
    });
    expect(stages[0].groups).toEqual([
      { index: 0, label: "Gruppe 1" },
      { index: 1, label: "Gruppe 2" },
    ]);
    // Roster by startingRank (never by player id — ids are regenerated on restore).
    expect(stages[0].slots).toEqual([
      { seed: 1, entryRank: null, groupIndex: 0, playerRank: 1, teamRank: null },
      { seed: 2, entryRank: null, groupIndex: 1, playerRank: 2, teamRank: null },
      { seed: 3, entryRank: null, groupIndex: 0, playerRank: 3, teamRank: null },
      { seed: 4, entryRank: null, groupIndex: 1, playerRank: 4, teamRank: null },
    ]);
    expect(stages[1].slots).toEqual([
      { seed: 1, entryRank: 1, groupIndex: null, playerRank: 2, teamRank: null },
      { seed: 2, entryRank: 2, groupIndex: null, playerRank: 1, teamRank: null },
    ]);
  });

  test("every round records which stage it belongs to", async () => {
    const backup = (await buildBackupJson("t-1")) as Record<string, unknown>;
    const rounds = backup.rounds as Array<Record<string, unknown>>;
    expect(rounds.map((r) => r.stageIndex)).toEqual([0, 1]);
  });

  test("the exported backup still validates against backupSchema", async () => {
    const backup = await buildBackupJson("t-1");
    expect(backupSchema.safeParse(JSON.parse(JSON.stringify(backup))).success).toBe(true);
  });
});

describe("TOURNAMENT_CHILD_MODELS", () => {
  test("includes stage, after round (so no played round is ever unstamped by a cascade)", () => {
    expect(TOURNAMENT_CHILD_MODELS).toContain("stage");
    expect(TOURNAMENT_CHILD_MODELS.indexOf("stage" as never)).toBeGreaterThan(
      TOURNAMENT_CHILD_MODELS.indexOf("round" as never),
    );
  });
});

describe("POST /restore — stage pipeline", () => {
  test("recreates stages, groups and slots and stamps the rounds", async () => {
    const backup = JSON.parse(
      JSON.stringify(await buildBackupJson("t-1")),
    ) as Record<string, unknown>;

    const res = await restore(backup);
    expect(res.status).toBe(200);

    // Stages first, in index order.
    expect(createdStages().map((s) => [s.index, s.pairingSystem])).toEqual([
      [0, "ROUND_ROBIN"],
      [1, "KNOCKOUT"],
    ]);
    expect(createdStages()[0]).toMatchObject({
      tournamentId: "t-1",
      name: "Vorrunde",
      status: "COMPLETED",
      rounds: 3,
      transitionRule: TOP_K_4,
    });

    // Groups belong to the NEW stage ids.
    const stage0 = idOf("stage", "index", 0);
    const stage1 = idOf("stage", "index", 1);
    expect(stage0).toEqual(expect.any(String));
    expect(stage1).toEqual(expect.any(String));
    expect(stage0).not.toBe("old-stage-0");
    expect((created.stageGroup ?? []).map((g) => [g.stageId, g.index, g.label])).toEqual([
      [stage0, 0, "Gruppe 1"],
      [stage0, 1, "Gruppe 2"],
    ]);
    const group = (index: number) => (created.stageGroup ?? []).find((g) => g.index === index)!.id;
    const player = (rank: number) => idOf("player", "startingRank", rank);

    // Slots point at the NEW player ids and the NEW group ids.
    expect(createdSlots().map((s) => [s.stageId, s.seed, s.entryRank, s.groupId, s.playerId, s.teamId])).toEqual([
      [stage0, 1, null, group(0), player(1), null],
      [stage0, 2, null, group(1), player(2), null],
      [stage0, 3, null, group(0), player(3), null],
      [stage0, 4, null, group(1), player(4), null],
      [stage1, 1, 1, null, player(2), null],
      [stage1, 2, 2, null, player(1), null],
    ]);

    // Rounds carry the REMAPPED stage id, not NULL and not the old one.
    expect(createdRounds().map((r) => [r.roundNumber, r.stageId])).toEqual([
      [1, stage0],
      [2, stage1],
    ]);
  });

  test("wipes the old stage rows before recreating them", async () => {
    const backup = JSON.parse(JSON.stringify(await buildBackupJson("t-1")));
    await restore(backup);
    expect(deleteManyCalls).toContain("stage");
    expect(deleteManyCalls.indexOf("stage")).toBeGreaterThan(
      deleteManyCalls.indexOf("round"),
    );
  });

  test("a backup with stages does NOT run the implicit-stage self-heal", async () => {
    const backup = JSON.parse(JSON.stringify(await buildBackupJson("t-1")));
    await restore(backup);
    expect(ensureImplicitStage).not.toHaveBeenCalled();
  });

  test("a legacy backup without stages restores and then self-heals", async () => {
    const legacy = {
      version: "1.0",
      exportedAt: "2026-04-05T10:00:00.000Z",
      tournament: {
        // An older backup names no tournament: it counts as this one's by
        // its type, name and start date (src/lib/backup-target.ts).
        name: "Pipeline Open",
        type: "SWISS",
        dateFrom: "2026-04-04T00:00:00.000Z",
        status: "IN_PROGRESS",
        timeControlType: "STANDARD",
        rounds: 5,
        ratedFide: false,
        ratedNational: true,
        pointsForBye: 1,
      },
      players: [
        { startingRank: 1, name: "Alice" },
        { startingRank: 2, name: "Bob" },
      ],
      rounds: [{ roundNumber: 1, status: "COMPLETED", pairings: [] }],
    };

    const res = await restore(legacy);

    expect(res.status).toBe(200);
    expect(createdStages()).toEqual([]);
    // The round is written stage-less, then `ensureImplicitStage` creates the
    // synthetic stage and stamps it (it does the `Round.stageId IS NULL` update
    // itself — see src/lib/stages/ensure-stage.ts).
    expect(createdRounds()[0].stageId).toBeNull();
    expect(ensureImplicitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "t-1",
        type: "SWISS",
        status: "IN_PROGRESS",
        rounds: 5,
      }),
    );
  });

  test("a slot whose player is missing from the backup is dropped, not mis-linked", async () => {
    const backup = JSON.parse(
      JSON.stringify(await buildBackupJson("t-1")),
    ) as Record<string, unknown>;
    const stages = backup.stages as Array<Record<string, unknown>>;
    (stages[1].slots as Array<Record<string, unknown>>)[0].playerRank = 99;

    await restore(backup);

    const koSlots = createdSlots().filter((s) => s.stageId === idOf("stage", "index", 1));
    expect(koSlots).toHaveLength(1);
    expect(koSlots[0]).toMatchObject({ seed: 2, playerId: idOf("player", "startingRank", 1) });
  });
});
