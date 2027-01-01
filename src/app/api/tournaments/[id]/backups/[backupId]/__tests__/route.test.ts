/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/score-sheets/relink", () => ({ readPlayersToRelink: async () => [], relinkPlayers: async () => undefined }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

vi.mock("@/lib/backup", () => ({
  buildTournamentData: vi.fn((t: Record<string, unknown>) => t),
  buildPlayerData: vi.fn((p: Record<string, unknown>) => p),
  buildTeamData: vi.fn((t: Record<string, unknown>) => t),
  TOURNAMENT_CHILD_MODELS: ["round", "player", "team"],
  createAutoBackup: vi.fn(async () => "auto-backup-id"),
  createRestoreSafetyBackup: vi.fn(async () => "safety-backup-id"),
  // Implicit-stage heal. The stage pipeline restore is covered by
  // src/lib/__tests__/backup-restore-stages.test.ts.
  healStagesAfterRestore: vi.fn(async () => undefined),
}));

const roundCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
  id: `round-${data.roundNumber}`,
  ...data,
}));
const pairingCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: "pairing-1" }));
const teamPairingCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: "tp-1" }));
const boardPairingCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: "bp-1" }));
const playerCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
  id: `player-${data.startingRank}`,
  ...data,
}));
const teamCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
  id: `team-${data.startingRank}`,
  ...data,
}));
const teamMemberCreate = vi.fn(async () => ({ id: "tm-1" }));
const deleteMany = vi.fn(async () => ({ count: 0 }));
const tournamentUpdate = vi.fn(async () => ({ id: "t1" }));
const tiebreakConfigCreateMany = vi.fn(async () => ({ count: 0 }));
const categoryConfigCreateMany = vi.fn(async () => ({ count: 0 }));
const roundScheduleCreateMany = vi.fn(async () => ({ count: 0 }));
const reportLayoutCreateMany = vi.fn(async () => ({ count: 0 }));
const forbiddenPairCreateMany = vi.fn(async () => ({ count: 0 }));
const prizeConfigCreateMany = vi.fn(async () => ({ count: 0 }));

/**
 * The restore writes each model with one `createMany` (src/lib/backup-write.ts);
 * the per-row spies above see every row it received, one call per row.
 */
const eachRow = (create: (args: { data: Record<string, unknown> }) => unknown) =>
  async ({ data }: { data: Record<string, unknown>[] }) => {
    for (const row of data) await create({ data: row });
    return { count: data.length };
  };

const fakeTx = {
  // lockTournamentRounds, the restore's first statement.
  $queryRaw: async () => [],
  round: { createMany: eachRow(roundCreate), deleteMany },
  pairing: { createMany: eachRow(pairingCreate) },
  teamPairing: { createMany: eachRow(teamPairingCreate) },
  boardPairing: { createMany: eachRow(boardPairingCreate) },
  player: { createMany: eachRow(playerCreate), deleteMany },
  // Review m21: a same-tournament restore of a team tournament reads its teams' open invitations.
  team: { createMany: eachRow(teamCreate), deleteMany, findMany: async () => [] },
  leagueInvite: { findMany: async () => [], update: async () => ({}) },
  teamMember: { createMany: eachRow(teamMemberCreate) },
  // Team leagues, Phase 5: the officials re-linked after a same-tournament restore (none here).
  teamOfficial: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
  forbiddenPair: { deleteMany, createMany: forbiddenPairCreateMany },
  registration: { deleteMany },
  checkIn: { deleteMany },
  magicLinkToken: { deleteMany },
  tiebreakConfig: { deleteMany, createMany: tiebreakConfigCreateMany },
  categoryConfig: { deleteMany, createMany: categoryConfigCreateMany },
  roundSchedule: { deleteMany, createMany: roundScheduleCreateMany },
  reportLayout: { deleteMany, createMany: reportLayoutCreateMany },
  prizeConfig: { deleteMany, createMany: prizeConfigCreateMany },
  tournament: { update: tournamentUpdate },
};

const transactionMock = vi.fn(async (cb: (tx: typeof fakeTx) => unknown) => cb(fakeTx));

vi.mock("@/lib/db", () => ({
  db: {
    tournamentBackup: { findUnique: vi.fn() },
    // The restore target (test-copy guard): a real tournament.
    tournament: { findUnique: vi.fn(async () => ({ name: "Test Cup", isTestCopy: false })) },
    $transaction: (cb: (tx: typeof fakeTx) => unknown) => transactionMock(cb),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";

const mockFindUnique = vi.mocked(db.tournamentBackup.findUnique);
const mockAuth = vi.mocked(requireTournamentAccess);

const baseTournament = {
  name: "Test Cup",
  type: "KNOCKOUT",
  status: "IN_PROGRESS",
  timeControlType: "STANDARD",
  rounds: 3,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
};

function makeParams() {
  return Promise.resolve({ id: "t1", backupId: "b1" });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  transactionMock.mockImplementation(async (cb) => cb(fakeTx));
});

describe("POST /api/tournaments/[id]/backups/[backupId] — restore field fidelity", () => {
  test("KO tiebreak backup: restores koTiebreakStage, koParentRoundNumber, koManualResolutions, chess960Sp on round; chess960Sp on pairing and boardPairing", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: baseTournament,
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [],
        rounds: [
          {
            roundNumber: 4,
            status: "COMPLETED",
            koBracketType: "WINNER",
            koRoundIndex: 2,
            koTiebreakStage: "RAPID",
            koParentRoundNumber: 3,
            koManualResolutions: { "slot-1": "player-1" },
            chess960Sp: 518,
            pairings: [
              {
                boardNumber: 1,
                whitePlayerRank: 1,
                blackPlayerRank: 2,
                result: "WHITE_WIN",
                isManual: false,
                koBracketSlot: 1,
                koMatchNumber: 1,
                chess960Sp: 518,
              },
            ],
            teamPairings: [],
          },
        ],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);

    expect(roundCreate).toHaveBeenCalledTimes(1);
    const roundArgs = roundCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(roundArgs).toMatchObject({
      koBracketType: "WINNER",
      koRoundIndex: 2,
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 3,
      chess960Sp: 518,
    });
    expect(roundArgs.koManualResolutions).toEqual({ "slot-1": "player-1" });

    expect(pairingCreate).toHaveBeenCalledTimes(1);
    const pairingArgs = pairingCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(pairingArgs).toMatchObject({
      koBracketSlot: 1,
      koMatchNumber: 1,
      chess960Sp: 518,
    });
  });

  test("KO team backup: restores chess960Sp on boardPairing", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: { ...baseTournament, type: "KNOCKOUT_TEAM" },
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [
          { startingRank: 1, name: "Team A", members: [{ boardNumber: 1, playerRank: 1 }] },
          { startingRank: 2, name: "Team B", members: [{ boardNumber: 1, playerRank: 2 }] },
        ],
        rounds: [
          {
            roundNumber: 1,
            status: "COMPLETED",
            koBracketType: "WINNER",
            koRoundIndex: 0,
            pairings: [],
            teamPairings: [
              {
                homeTeamRank: 1,
                awayTeamRank: 2,
                homeScore: 2,
                awayScore: 0,
                isForfeit: false,
                koBracketSlot: 1,
                koMatchNumber: 1,
                boardPairings: [
                  {
                    boardNumber: 1,
                    whitePlayerRank: 1,
                    blackPlayerRank: 2,
                    result: "WHITE_WIN",
                    chess960Sp: 700,
                  },
                ],
              },
            ],
          },
        ],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);

    expect(boardPairingCreate).toHaveBeenCalledTimes(1);
    const bpArgs = boardPairingCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(bpArgs).toMatchObject({ chess960Sp: 700 });
  });

  // docs/plans/arbiter-flexibility.md, Phase 3: the system that paired each
  // round survives a restore; a backup without it restores null.
  test("restores Round.pairingSystem (absent → the column default, NULL)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: { ...baseTournament },
        players: [{ startingRank: 1, name: "Alice", active: true }],
        rounds: [
          { roundNumber: 1, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [] },
          { roundNumber: 2, status: "PAIRED", pairingSystem: "SWISS", pairings: [] },
          { roundNumber: 3, status: "PAIRED", pairings: [] },
        ],
      },
    } as never);
    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);
    const systems = roundCreate.mock.calls.map((c) => (c[0].data as { pairingSystem?: unknown }).pairingSystem);
    expect(systems).toEqual(["ROUND_ROBIN", "SWISS", undefined]);
  });

  test("team backup: restores TeamPairing.isManual (a backup without it: the column default, false)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: { ...baseTournament, type: "SWISS_TEAM" },
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [
          { startingRank: 1, name: "Team A", active: true, members: [{ boardNumber: 1, playerRank: 1 }] },
          { startingRank: 2, name: "Team B", active: false, members: [{ boardNumber: 1, playerRank: 2 }] },
        ],
        rounds: [
          {
            roundNumber: 1,
            status: "PAIRED",
            pairings: [],
            teamPairings: [
              { homeTeamRank: 1, awayTeamRank: 2, isManual: true, boardPairings: [] },
              { homeTeamRank: 2, awayTeamRank: null, boardPairings: [] },
            ],
          },
        ],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);

    expect(teamPairingCreate).toHaveBeenCalledTimes(2);
    expect(teamPairingCreate.mock.calls[0][0].data).toMatchObject({ isManual: true });
    expect(teamPairingCreate.mock.calls[1][0].data).not.toHaveProperty("isManual");
    // Final review, finding 4: a backup without matchNumber numbers its
    // matches by their order in the file.
    expect(teamPairingCreate.mock.calls.map((c) => c[0].data.matchNumber)).toEqual([1, 2]);
  });

  test("team backup: restores TeamPairing.matchNumber as stored", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: { ...baseTournament, type: "SWISS_TEAM" },
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [
          { startingRank: 1, name: "Team A", active: true, members: [{ boardNumber: 1, playerRank: 1 }] },
          { startingRank: 2, name: "Team B", active: true, members: [{ boardNumber: 1, playerRank: 2 }] },
        ],
        rounds: [
          {
            roundNumber: 1,
            status: "PAIRED",
            pairings: [],
            teamPairings: [
              { homeTeamRank: 2, awayTeamRank: null, matchNumber: 2, boardPairings: [] },
              { homeTeamRank: 1, awayTeamRank: 2, matchNumber: 1, boardPairings: [] },
            ],
          },
        ],
      },
    } as never);

    await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect(teamPairingCreate.mock.calls.map((c) => c[0].data.matchNumber)).toEqual([2, 1]);
  });

  test("control: plain Swiss backup with no KO/960 fields restores rounds/pairings without error and without spurious KO fields", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: { ...baseTournament, type: "SWISS" },
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [],
        rounds: [
          {
            roundNumber: 1,
            status: "COMPLETED",
            koBracketType: null,
            koRoundIndex: null,
            koTiebreakStage: null,
            koParentRoundNumber: null,
            koManualResolutions: null,
            chess960Sp: null,
            pairings: [
              {
                boardNumber: 1,
                whitePlayerRank: 1,
                blackPlayerRank: 2,
                result: "WHITE_WIN",
                isManual: false,
                koBracketSlot: null,
                koMatchNumber: null,
                chess960Sp: null,
              },
            ],
            teamPairings: [],
          },
        ],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);

    expect(roundCreate).toHaveBeenCalledTimes(1);
    const roundArgs = roundCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(roundArgs).toMatchObject({
      koBracketType: null,
      koRoundIndex: null,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      chess960Sp: null,
    });

    expect(pairingCreate).toHaveBeenCalledTimes(1);
    const pairingArgs = pairingCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(pairingArgs).toMatchObject({
      koBracketSlot: null,
      koMatchNumber: null,
      chess960Sp: null,
    });
  });
});

describe("POST /api/tournaments/[id]/backups/[backupId] — malformed stored backup data", () => {
  test("players not an array → 400 { error: invalidBackupData, details }, no DB write", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: baseTournament,
        players: "not-an-array",
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    const typed = res as unknown as { status: number; body?: unknown };
    expect(typed.status).toBe(400);

    const body = (await (res as unknown as Response).json()) as { error: string; details: unknown };
    expect(body.error).toBe("invalidBackupData");
    expect(body.details).toBeDefined();
    expect(transactionMock).not.toHaveBeenCalled();
    expect(roundCreate).not.toHaveBeenCalled();
    expect(playerCreate).not.toHaveBeenCalled();
  });

  test("missing tournament block → 400 { error: invalidBackupData, details }, no DB write", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        players: [{ startingRank: 1, name: "Alice" }],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    const typed = res as unknown as { status: number };
    expect(typed.status).toBe(400);

    const body = (await (res as unknown as Response).json()) as { error: string; details: unknown };
    expect(body.error).toBe("invalidBackupData");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  test("a teamPairing missing homeTeamRank → 400 { error: invalidBackupData, details }, no DB write", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: baseTournament,
        players: [
          { startingRank: 1, name: "Alice" },
          { startingRank: 2, name: "Bob" },
        ],
        teams: [],
        rounds: [{
          roundNumber: 1,
          status: "PAIRED",
          pairings: [],
          teamPairings: [{ awayTeamRank: 2 }],
        }],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    const typed = res as unknown as { status: number };
    expect(typed.status).toBe(400);

    const body = (await (res as unknown as Response).json()) as { error: string; details: unknown };
    expect(body.error).toBe("invalidBackupData");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  test("a valid backup with the new child-collection shapes still restores end-to-end", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        tournament: baseTournament,
        players: [
          { startingRank: 1, name: "Alice", active: true },
          { startingRank: 2, name: "Bob", active: true },
        ],
        teams: [],
        rounds: [{
          roundNumber: 1,
          status: "COMPLETED",
          pairings: [],
          teamPairings: [],
        }],
        tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ", priority: 1 }],
        categoryConfigs: [{ type: "AGE", name: "U18", maxValue: 18, priority: 1 }],
        roundSchedules: [{ roundNumber: 1, dateTime: "2026-04-05T09:00:00.000Z" }],
        reportLayouts: [{
          name: "Default", reportType: "standings", isDefault: true,
          columns: [{ key: "rank" }], fontSize: 12, fontFamily: "sans-serif", linesPerPage: 40,
        }],
        forbiddenPairs: [{ player1Rank: 1, player2Rank: 2 }],
        prizeConfigs: [{ place: 1, amount: 100 }],
      },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(500);
    expect((res as unknown as { status?: number }).status ?? 200).not.toBe(400);

    expect(tiebreakConfigCreateMany).toHaveBeenCalledTimes(1);
    expect(categoryConfigCreateMany).toHaveBeenCalledTimes(1);
    expect(roundScheduleCreateMany).toHaveBeenCalledTimes(1);
    expect(reportLayoutCreateMany).toHaveBeenCalledTimes(1);
    expect(forbiddenPairCreateMany).toHaveBeenCalledTimes(1);
    expect(prizeConfigCreateMany).toHaveBeenCalledTimes(1);
  });
});

/**
 * Error contract after the route-helper conversion
 * (docs/plans/api-route-helpers-sweep-guide.md): invalid stored backup data
 * reports the Zod issues array, and an unexpected failure is a 500 that goes
 * through the admin-alerting errorResponse.
 */
describe("POST /api/tournaments/[id]/backups/[backupId] — error contract", () => {
  test("invalid stored backup data → 400 invalidBackupData with the Zod issues array", async () => {
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: { version: "1.0", exportedAt: new Date().toISOString(), players: "nope" },
    } as never);

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("invalidBackupData");
    expect(Array.isArray(body.details)).toBe(true);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFindUnique.mockResolvedValue({
      id: "b1",
      tournamentId: "t1",
      data: { version: "1.0", exportedAt: new Date().toISOString(), tournament: baseTournament, players: [] },
    } as never);
    vi.mocked(createRestoreSafetyBackup).mockRejectedValueOnce(new Error("db down"));

    const res = await POST(new Request("http://x", { method: "POST" }), { params: makeParams() });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/backups/[backupId]", status: 500 },
    });
  });
});
