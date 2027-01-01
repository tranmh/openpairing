/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Behavioral validation + danger-zone coverage for the in-scope mutating
 * routes, executed as the tournament OWNER so only the body/slug layer is
 * under test (the guard chain is covered by mutation-auth.test.ts).
 *
 * - Zod-invalid bodies → 400 with the { error, details } contract
 *   (route-level follow-ups to Batch 13's BUG-006 garbage dates and
 *   BUG-007 tiebreak enum tightening).
 * - Collaborator permission enums: neither READ_ONLY nor OWNER is
 *   grantable through the API (docs/plans/arbiter-read-only-access.md
 *   keeps READ_ONLY out of PermissionLevel; OWNER is derived, not stored).
 * - Danger zone: server-side slug confirmation actually blocks the wipe
 *   (order pinned behaviorally, not by source grep), reset deletes exactly
 *   the documented child set, copy resets identity fields.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue("backup-1"),
  buildTournamentData: vi.fn(() => ({})),
  buildPlayerData: vi.fn(() => ({})),
  buildTeamData: vi.fn(() => ({})),
  TOURNAMENT_CHILD_MODELS: [],
}));

vi.mock("@/lib/images/service", () => ({
  deleteAllTournamentImages: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

const txMock = {
  // Round locks (lockTournamentRounds before the reset's round deletion).
  $queryRaw: vi.fn(async () => []),
  tournament: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "new-t", ...data })),
    update: vi.fn(),
    findUnique: vi.fn(),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  },
  round: { deleteMany: vi.fn() },
  // resetStagePipeline: playoff stages, dense indexes, later-stage slots.
  stage: {
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    update: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
  },
  stageSlot: { deleteMany: vi.fn() },
  forbiddenPair: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
  registration: { deleteMany: vi.fn() },
  checkIn: { deleteMany: vi.fn() },
  magicLinkToken: { deleteMany: vi.fn() },
  player: { create: vi.fn(async () => ({ id: "np" })), deleteMany: vi.fn() },
  team: { create: vi.fn(async () => ({ id: "nt" })), deleteMany: vi.fn() },
  teamMember: { create: vi.fn() },
  tiebreakConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  categoryConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), create: vi.fn(), createMany: vi.fn() },
  prizeConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  roundSchedule: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  reportLayout: { createMany: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn(), create: vi.fn() },
    round: { count: vi.fn(), findFirst: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
    registration: { count: vi.fn() },
    checkIn: { count: vi.fn() },
    // reset: a pipeline (more than one stage) locks its Stage / Team rows first.
    stage: { count: vi.fn(async () => 1) },
    tiebreakConfig: { findMany: vi.fn() },
    categoryConfig: { findMany: vi.fn() },
    prizeConfig: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    forbiddenPair: { findMany: vi.fn() },
    reportLayout: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { deleteAllTournamentImages } from "@/lib/images/service";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body?: unknown };

const TOURNAMENT = {
  id: "t1",
  createdById: "owner-id",
  publicSlug: "my-slug",
  type: "SWISS",
  rounds: 5,
  status: "IN_PROGRESS",
  name: "Open",
  players: [
    { id: "p1", name: "A", group: "X", startingRank: 1, ratingNational: 1500, ratingInternational: 0, birthDate: null, active: true },
    { id: "p2", name: "B", group: "X", startingRank: 2, ratingNational: 1400, ratingInternational: 0, birthDate: null, active: true },
  ],
  teams: [],
  stages: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  roundSchedules: [],
  reportLayouts: [],
  forbiddenPairs: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    user: { id: "owner-id", role: "ARBITER", email: "o@x", name: "O" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id: "owner-id",
    role: "ARBITER",
    email: "o@x",
    name: "O",
  } as never);
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null as never);
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
  vi.mocked(db.round.findFirst).mockResolvedValue(null as never);
  vi.mocked(db.registration.count).mockResolvedValue(0 as never);
  vi.mocked(db.checkIn.count).mockResolvedValue(0 as never);
  mockTransaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (tx: unknown) => unknown)(txMock);
    if (Array.isArray(arg)) return Promise.all(arg);
    return arg;
  });
});

const idParams = Promise.resolve({ id: "t1" });
const collabParams = Promise.resolve({ id: "t1", collaboratorId: "c1" });

function jsonRequest(body: unknown, url = "http://localhost/api/tournaments/t1"): Request {
  return { url, json: () => Promise.resolve(body) } as unknown as Request;
}

function expectZod400(res: MockResponse, errorKey: string) {
  expect(res.status).toBe(400);
  const body = res.body as Record<string, unknown>;
  expect(body.error).toBe(errorKey);
  expect(body.details).toBeDefined();
}

describe("Zod-invalid bodies → 400 { error, details }", () => {
  test("PUT / with a Date-unparseable dateFrom → 400, not 500 (BUG-006 route level)", async () => {
    const { PUT } = await import("../route");
    const res = (await PUT(
      jsonRequest({
        name: "Open",
        type: "SWISS",
        timeControlType: "STANDARD",
        rounds: 5,
        sortingDisplay: "NAT_THEN_INT_RATING",
        colorForHome: "WHITE",
        pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
        ratedFide: false,
        ratedNational: false,
        pointsForBye: 1,
        pointsForRequestedBye: 0.5,
        dateFrom: "not a date at all",
      }),
      { params: idParams },
    )) as MockResponse;
    expectZod400(res, "validationFailed");
    expect(vi.mocked(db.tournament.update)).not.toHaveBeenCalled();
    expect(txMock.tournament.update).not.toHaveBeenCalled();
  });

  test("POST /collaborators with permission READ_ONLY → 400 (read tier is NOT grantable)", async () => {
    const { POST } = await import("../collaborators/route");
    const res = (await POST(jsonRequest({ userId: "u2", permission: "READ_ONLY" }), {
      params: idParams,
    })) as MockResponse;
    expectZod400(res, "validationFailed");
    expect(vi.mocked(db.tournamentCollaborator.create)).not.toHaveBeenCalled();
  });

  test("PUT /collaborators/[collaboratorId] with permission OWNER → 400 (ownership is derived, not stored)", async () => {
    const { PUT } = await import("../collaborators/[collaboratorId]/route");
    const res = (await PUT(jsonRequest({ permission: "OWNER" }), {
      params: collabParams,
    })) as MockResponse;
    expectZod400(res, "validationFailed");
  });

  test("PUT /tiebreaks with an unknown tiebreak type → 400 before Prisma (BUG-007 route level)", async () => {
    const { PUT } = await import("../tiebreaks/route");
    const res = (await PUT(
      jsonRequest({ tiebreaks: [{ type: "NOT_A_TIEBREAK", priority: 1 }] }),
      { params: idParams },
    )) as MockResponse;
    expectZod400(res, "validationFailed");
    expect(txMock.tiebreakConfig.deleteMany).not.toHaveBeenCalled();
  });

  test("PUT /categories with an unknown category type → 400 { error, details }", async () => {
    const { PUT } = await import("../categories/route");
    const res = (await PUT(
      jsonRequest({ categories: [{ type: "SHOE_SIZE", name: "X", maxValue: 2016, priority: 1 }] }),
      { params: idParams },
    )) as MockResponse;
    expectZod400(res, "validationFailed");
  });

  test("PUT /prizes with place 0 → 400 { error: invalidInput, details }", async () => {
    const { PUT } = await import("../prizes/route");
    const res = (await PUT(jsonRequest({ prizes: [{ place: 0, amount: 100 }] }), {
      params: idParams,
    })) as MockResponse;
    expectZod400(res, "invalidInput");
    expect(txMock.prizeConfig.deleteMany).not.toHaveBeenCalled();
  });

  test("PUT /forbidden-pairs with player paired against himself → 400 { error: invalidInput, details }", async () => {
    const { PUT } = await import("../forbidden-pairs/route");
    const res = (await PUT(jsonRequest({ pairs: [{ player1Id: "p1", player2Id: "p1" }] }), {
      params: idParams,
    })) as MockResponse;
    expectZod400(res, "invalidInput");
    expect(txMock.forbiddenPair.deleteMany).not.toHaveBeenCalled();
  });

  test("PUT /schedule with malformed schedules → 400 { error, details }", async () => {
    const { PUT } = await import("../schedule/route");
    const res = (await PUT(jsonRequest({ schedules: [{ roundNumber: 1, dateTime: "yesterday" }] }), {
      params: idParams,
    })) as MockResponse;
    expectZod400(res, "validationFailed");
  });

  test("PUT /schedule with roundNumber beyond tournament rounds → 400 roundExceedsTournamentRounds", async () => {
    const { PUT } = await import("../schedule/route");
    const res = (await PUT(
      jsonRequest({ schedules: [{ roundNumber: 99, dateTime: "2026-08-01T10:00:00Z" }] }),
      { params: idParams },
    )) as MockResponse;
    expect(res.status).toBe(400);
    expect((res.body as Record<string, unknown>).error).toBe("roundExceedsTournamentRounds");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("POST /restore with a non-backup body → 400 { error: invalidBackupFormat, details }", async () => {
    const { POST } = await import("../restore/route");
    const res = (await POST(jsonRequest({ hello: "world" }), { params: idParams })) as MockResponse;
    expectZod400(res, "invalidBackupFormat");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("POST /split with an unknown splitBy → 400 splitInvalidSplitBy", async () => {
    const { POST } = await import("../split/route");
    const res = (await POST(jsonRequest({ splitBy: "banana" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "splitInvalidSplitBy" });
  });

  test("POST /split where every player shares one group → 400 splitWouldYieldOneGroup", async () => {
    const { POST } = await import("../split/route");
    const res = (await POST(jsonRequest({ splitBy: "group" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "splitWouldYieldOneGroup" });
    expect(txMock.tournament.create).not.toHaveBeenCalled();
  });
});

describe("PUT / action=setStatus", () => {
  test("rejects statuses outside COMPLETED/IN_PROGRESS (no silent SETUP downgrade)", async () => {
    const { PUT } = await import("../route");
    const res = (await PUT(jsonRequest({ action: "setStatus", status: "SETUP" }), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "validationFailed" });
    expect(vi.mocked(db.tournament.update)).not.toHaveBeenCalled();
  });

  test("COMPLETED transition updates status and writes a TOURNAMENT_STATUS_CHANGED audit", async () => {
    // A played round exists (COMPLETED needs one, decision 2026-12-13).
    vi.mocked(db.round.count).mockResolvedValue(1 as never);
    const { PUT } = await import("../route");
    const res = (await PUT(jsonRequest({ action: "setStatus", status: "COMPLETED" }), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, status: "COMPLETED" });
    expect(vi.mocked(db.tournament.update)).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "TOURNAMENT_STATUS_CHANGED",
        before: { status: "IN_PROGRESS" },
        after: { status: "COMPLETED" },
      }),
    );
  });

  test("same-status request is a no-op (no update, no audit)", async () => {
    mockTournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, status: "COMPLETED" } as never);
    const { PUT } = await import("../route");
    const res = (await PUT(jsonRequest({ action: "setStatus", status: "COMPLETED" }), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(200);
    expect(vi.mocked(db.tournament.update)).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });
});

describe("danger zone — POST /reset slug confirmation (behavioral)", () => {
  test("wrong slug → 400 slugDoesNotMatch, no backup, nothing deleted", async () => {
    const { POST } = await import("../reset/route");
    const res = (await POST(jsonRequest({ confirmSlug: "wrong" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugDoesNotMatch" });
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("missing slug → 400 slugConfirmationRequired", async () => {
    const { POST } = await import("../reset/route");
    const res = (await POST(jsonRequest({}), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugConfirmationRequired" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("correct slug → backup FIRST, then exactly the documented child set is wiped, status → SETUP", async () => {
    const { POST } = await import("../reset/route");
    const res = (await POST(jsonRequest({ confirmSlug: "my-slug" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, backupId: "backup-1" });
    expect(vi.mocked(createAutoBackup)).toHaveBeenCalledWith("t1", "RESET");
    for (const model of ["round", "forbiddenPair", "registration", "checkIn", "magicLinkToken"] as const) {
      expect(txMock[model].deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    }
    // Players, teams and configuration MUST survive a reset.
    expect(txMock.player.deleteMany).not.toHaveBeenCalled();
    expect(txMock.team.deleteMany).not.toHaveBeenCalled();
    expect(txMock.tiebreakConfig.deleteMany).not.toHaveBeenCalled();
    // The KO bracket size and the stage statuses go back to "not started".
    expect(txMock.tournament.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "SETUP", completedAt: null, koTotalRounds: null },
    });
    expect(txMock.stage.updateMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1" },
      data: { status: "PENDING" },
    });
  });
});

describe("danger zone — DELETE / slug confirmation (behavioral)", () => {
  test("missing confirmSlug → 400, tournament NOT deleted", async () => {
    const { DELETE } = await import("../route");
    const res = (await DELETE(jsonRequest(undefined, "http://localhost/api/tournaments/t1"), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugConfirmationRequired" });
    expect(vi.mocked(db.tournament.delete)).not.toHaveBeenCalled();
    expect(txMock.tournament.deleteMany).not.toHaveBeenCalled();
  });

  test("wrong confirmSlug → 400, tournament NOT deleted", async () => {
    const { DELETE } = await import("../route");
    const res = (await DELETE(
      jsonRequest(undefined, "http://localhost/api/tournaments/t1?confirmSlug=wrong"),
      { params: idParams },
    )) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugDoesNotMatch" });
    expect(vi.mocked(db.tournament.delete)).not.toHaveBeenCalled();
    expect(txMock.tournament.deleteMany).not.toHaveBeenCalled();
  });

  test("correct confirmSlug → deletes and sweeps external image blobs", async () => {
    const { DELETE } = await import("../route");
    const res = (await DELETE(
      jsonRequest(undefined, "http://localhost/api/tournaments/t1?confirmSlug=my-slug"),
      { params: idParams },
    )) as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    // In one transaction after the tournament-wide locks (src/lib/rounds/
    // tournament-wide.ts): the held rounds, then the tournament.
    expect(txMock.round.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(txMock.tournament.deleteMany).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(vi.mocked(db.tournament.delete)).not.toHaveBeenCalled();
    expect(vi.mocked(deleteAllTournamentImages)).toHaveBeenCalledWith("t1");
  });
});

describe("POST /copy resets identity fields on the child", () => {
  test("child gets SETUP status, cleared tokens, caller ownership, fresh slug", async () => {
    const { POST } = await import("../copy/route");
    const res = (await POST(jsonRequest(undefined), { params: idParams })) as MockResponse;
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: "new-t" });

    expect(txMock.tournament.create).toHaveBeenCalledTimes(1);
    const data = (txMock.tournament.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.name).toBe("Open (Copy)");
    expect(data.status).toBe("SETUP");
    expect(data.registrationToken).toBeNull();
    expect(data.isInviteOnly).toBe(false);
    expect(data.rrHostPlayerId).toBeNull();
    expect(data.databaseKey).toBeNull();
    expect(data.createdById).toBe("owner-id");
    // chess960Sp deliberately not copied — a copied tournament draws fresh.
    expect(data.chess960Sp).toBeUndefined();
    // BUG-008 regression: the copy must never reuse the source slug.
    expect(data.publicSlug).not.toBe("my-slug");
    expect(data.publicSlug).toMatch(/^my-slug-copy-/);
  });
});
