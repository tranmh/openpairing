/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

// Mock all dependencies the restore route imports.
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

// The snapshot the restore takes first (restore-safety-backup.test.ts).
vi.mock("@/lib/backup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/backup")>()),
  createRestoreSafetyBackup: vi.fn(async () => "safety-backup"),
}));

// This KO backup predates the stage pipeline (no `stages` key), so the restore
// runs the implicit-stage self-heal afterwards. Its own suite covers it.
vi.mock("@/lib/stages/ensure-stage", () => ({
  ensureImplicitStage: vi.fn(async () => null),
}));

// The restore writes in batches since 6c61ec72 (one `createMany` per model,
// src/lib/backup-write.ts) and reads the target's counts first
// (RESTORE_OTHER_TOURNAMENT, `_count`); the mock records what each model's
// `createMany` received, as backup-restore-stages.test.ts does.
const created: Record<string, Array<Record<string, unknown>>> = {};
const tournamentUpdates: Array<{ data: Record<string, unknown> }> = [];

vi.mock("@/lib/db", () => {
  function recorder(model: string) {
    return async (args: { data: Array<Record<string, unknown>> }) => {
      (created[model] ??= []).push(...args.data);
      return { count: args.data.length };
    };
  }
  const deleter = async () => ({ count: 0 });
  const writable = [
    "subgroup", "player", "team", "teamMember", "stage", "stageGroup", "stageSlot", "round",
    "pairing", "teamPairing", "boardPairing", "excludedRound", "registration", "teamRegistration",
    "checkIn", "tiebreakConfig", "categoryConfig", "roundSchedule", "reportLayout", "forbiddenPair",
    "prizeConfig", "magicLinkToken",
  ];
  const models: Record<string, unknown> = Object.fromEntries(
    writable.map((m) => [m, { createMany: recorder(m), deleteMany: deleter }]),
  );
  models.tournament = {
    update: async (args: { data: Record<string, unknown> }) => {
      tournamentUpdates.push(args);
      return { id: "t-1", ...args.data };
    },
    // The restore target: a real KNOCKOUT tournament with this backup's name,
    // type and start date, so the upload is its own (no RESTORE_OTHER_TOURNAMENT
    // block; an upload without a tournament id needs all three, backup-target.ts).
    findUnique: async () => ({
      id: "t-1",
      name: "Spring Cup",
      type: "KNOCKOUT",
      dateFrom: new Date("2026-04-05T00:00:00.000Z"),
      isTestCopy: false,
      _count: { players: 2, roundsList: 2 },
    }),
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


const knockoutBackup = {
  version: "1.0",
  exportedAt: "2026-04-05T10:00:00.000Z",
  tournament: {
    name: "Spring Cup",
    type: "KNOCKOUT",
    dateFrom: "2026-04-05T00:00:00.000Z",
    status: "IN_PROGRESS",
    timeControlType: "STANDARD",
    rounds: 3,
    ratedFide: false,
    ratedNational: true,
    pointsForBye: 1,
    koBracketFormat: "DOUBLE_ELIMINATION",
    koGamesPerMatch: 2,
    koSeedingMethod: "BY_RATING",
    koThirdPlaceMatch: true,
  },
  players: [
    { startingRank: 1, name: "Alice", active: true },
    { startingRank: 2, name: "Bob", active: true },
  ],
  rounds: [
    {
      roundNumber: 1,
      status: "COMPLETED",
      koBracketType: "WINNER",
      koRoundIndex: 0,
      pairings: [
        {
          boardNumber: 1,
          whitePlayerRank: 1,
          blackPlayerRank: 2,
          result: "WHITE_WIN",
          isManual: false,
          koBracketSlot: 0,
          koMatchNumber: 1,
        },
      ],
      teamPairings: [],
    },
    {
      roundNumber: 2,
      status: "PAIRED",
      koBracketType: "LOSER",
      koRoundIndex: 0,
      pairings: [],
      teamPairings: [],
    },
  ],
};


beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(created)) delete created[key];
  tournamentUpdates.length = 0;
});

async function restore() {
  const { POST } = await import("@/app/api/tournaments/[id]/restore/route");
  const req = { json: async () => knockoutBackup } as Request;
  const params = Promise.resolve({ id: "t-1" });
  return (await POST(req, { params })) as { status: number; body: unknown };
}

describe("POST /api/tournaments/[id]/restore — KO field round-trip", () => {
  test("writes koBracketType / koRoundIndex on Round during restore", async () => {
    const res = await restore();

    expect(res.status).toBe(200);
    const rounds = created.round ?? [];
    // Round 1 had koBracketType=WINNER, koRoundIndex=0
    expect(rounds.find((r) => r.roundNumber === 1)).toMatchObject({ koBracketType: "WINNER", koRoundIndex: 0 });
    // Round 2 had koBracketType=LOSER
    expect(rounds.find((r) => r.roundNumber === 2)).toMatchObject({ koBracketType: "LOSER", koRoundIndex: 0 });
  });

  test("writes koBracketSlot / koMatchNumber on Pairing during restore", async () => {
    const res = await restore();

    expect(res.status).toBe(200);
    expect(created.pairing).toHaveLength(1);
    expect(created.pairing![0]).toMatchObject({ koBracketSlot: 0, koMatchNumber: 1 });
  });

  test("writes the four KO Tournament fields during restore", async () => {
    const res = await restore();

    expect(res.status).toBe(200);
    expect(tournamentUpdates.length).toBeGreaterThan(0);
    expect(tournamentUpdates[0].data).toMatchObject({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: true,
    });
  });
});


// ─── Round-trip via backup serializer + restore ─────────────────────

describe("backup → restore → backup round-trip preserves KO fields", () => {
  test("buildTournamentData preserves KO fields", async () => {
    const { buildTournamentData } = await import("@/lib/backup");
    const built = buildTournamentData(knockoutBackup.tournament);
    expect(built).toMatchObject({
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: true,
    });
  });
});
