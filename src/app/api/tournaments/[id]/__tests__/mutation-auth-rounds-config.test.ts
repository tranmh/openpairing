/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeAll, beforeEach } from "vitest";

/**
 * Batch 18 extension of the Batch 16 behavioral auth matrix
 * (mutation-auth.test.ts) to the handlers that batch deferred: the rounds
 * family (POST /rounds, PATCH/DELETE /rounds/[n], pairings, regenerate,
 * starting-position, exclusions PUT, resolve-tied-match) and the remaining
 * config routes (backups/[backupId] GET/POST/DELETE, images POST,
 * disputes/[disputeId] PATCH). Runs the REAL @/lib/auth-helpers with only
 * @/lib/auth and @/lib/db mocked; every request body REJECTS on read so a
 * guard-after-parse regression flips these to 500.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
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
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/audit/log", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit/actor", () => ({
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: vi.fn(async () => undefined),
}));
vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn(async () => undefined),
  fenToSp: vi.fn(() => 518),
  spToFen: vi.fn(() => "fen"),
  drawSp: vi.fn(() => 518),
}));
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({
    generatePairings: vi.fn(async () => ({ pairings: [], byes: [] })),
    generatePairingsWithTrf: vi.fn(async () => ({ pairings: [], byes: [] })),
  })),
}));
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));
vi.mock("@/lib/pairing/preflight-validation", () => ({
  validatePairingInput: vi.fn(() => null),
  formatPreflightError: vi.fn(() => ({ error: "preflight" })),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: vi.fn(),
  serializeImage: vi.fn((i: unknown) => i),
  GalleryFullError: class GalleryFullError extends Error {},
}));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(() => ({ get: vi.fn() })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    round: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    pairing: { findUnique: vi.fn(), findMany: vi.fn() },
    boardPairing: { findUnique: vi.fn(), findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    excludedRound: { findMany: vi.fn() },
    forbiddenPair: { findMany: vi.fn() },
    tournamentBackup: { findUnique: vi.fn(), delete: vi.fn() },
    tournamentImage: { findMany: vi.fn() },
    resultDispute: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockCollaboratorFindUnique = vi.mocked(db.tournamentCollaborator.findUnique);

type MockResponse = { status: number; body?: unknown };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

const TOURNAMENT = { id: "t1", createdById: "owner-id", publicSlug: "my-slug" };

function guardedRequest(url = "http://localhost/api/tournaments/t1/rounds"): Request {
  return {
    url,
    json: () => Promise.reject(new Error("body must not be parsed before the auth guard")),
    formData: () => Promise.reject(new Error("form must not be parsed before the auth guard")),
    headers: { get: () => null },
  } as unknown as Request;
}

const idParams = Promise.resolve({ id: "t1" });
const roundParams = Promise.resolve({ id: "t1", roundNumber: "2" });
const backupParams = Promise.resolve({ id: "t1", backupId: "b1" });
const disputeParams = Promise.resolve({ id: "t1", disputeId: "d1" });

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({
    user: { id, role, email: "c@x", name: "C" },
  } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
});

const routes: Array<{
  name: string;
  load: () => Promise<Handler>;
  params: Promise<Record<string, string>>;
  /** Secondary permission tier enforced after the base mutation guard. */
  tier: "base" | "config";
}> = [
  { name: "POST /rounds", load: async () => (await import("../rounds/route")).POST as Handler, params: idParams, tier: "base" },
  { name: "PATCH /rounds/[n]", load: async () => (await import("../rounds/[roundNumber]/route")).PATCH as Handler, params: roundParams, tier: "base" },
  { name: "DELETE /rounds/[n]", load: async () => (await import("../rounds/[roundNumber]/route")).DELETE as Handler, params: roundParams, tier: "base" },
  { name: "PATCH /rounds/[n]/pairings", load: async () => (await import("../rounds/[roundNumber]/pairings/route")).PATCH as Handler, params: roundParams, tier: "base" },
  { name: "POST /rounds/[n]/regenerate", load: async () => (await import("../rounds/[roundNumber]/regenerate/route")).POST as Handler, params: roundParams, tier: "base" },
  { name: "PUT /rounds/[n]/starting-position", load: async () => (await import("../rounds/[roundNumber]/starting-position/route")).PUT as Handler, params: roundParams, tier: "base" },
  { name: "PUT /rounds/[n]/exclusions", load: async () => (await import("../rounds/[roundNumber]/exclusions/route")).PUT as Handler, params: roundParams, tier: "base" },
  { name: "POST /rounds/[n]/resolve-tied-match", load: async () => (await import("../rounds/[roundNumber]/resolve-tied-match/route")).POST as Handler, params: roundParams, tier: "base" },
  { name: "GET /backups/[backupId]", load: async () => (await import("../backups/[backupId]/route")).GET as Handler, params: backupParams, tier: "base" },
  { name: "POST /backups/[backupId] (restore)", load: async () => (await import("../backups/[backupId]/route")).POST as Handler, params: backupParams, tier: "config" },
  { name: "DELETE /backups/[backupId]", load: async () => (await import("../backups/[backupId]/route")).DELETE as Handler, params: backupParams, tier: "base" },
  { name: "GET /images (management list)", load: async () => (await import("../images/route")).GET as Handler, params: idParams, tier: "base" },
  { name: "POST /images", load: async () => (await import("../images/route")).POST as Handler, params: idParams, tier: "config" },
  { name: "PATCH /disputes/[disputeId]", load: async () => (await import("../disputes/[disputeId]/route")).PATCH as Handler, params: disputeParams, tier: "base" },
];

// Importing a route handler pulls in its whole dependency graph; when the full
// suite saturates the machine the transform can exceed the 5s test timeout, so
// warm the module cache up front (imports inside tests then resolve instantly).
beforeAll(async () => {
  await Promise.all(routes.map((route) => route.load()));
}, 120_000);

async function call(route: (typeof routes)[number]): Promise<MockResponse> {
  const handler = await route.load();
  return (await handler(guardedRequest(), { params: route.params })) as MockResponse;
}

describe.each(routes)("$name — mutation guard chain (real auth-helpers)", (route) => {
  test("unauthenticated → 401 unauthorized", async () => {
    mockAuth.mockResolvedValue(null as never);
    const res = await call(route);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthorized" });
  });

  test("stale JWT (user row deleted) → 401 sessionInvalid", async () => {
    loginAs("ARBITER", "ghost-id");
    mockUserFindUnique.mockResolvedValue(null as never);
    const res = await call(route);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "sessionInvalid" });
  });

  test("PLAYER → 403 forbidden", async () => {
    loginAs("PLAYER");
    const res = await call(route);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });

  test("foreign ARBITER (IDOR) → 403 forbidden, never READ_ONLY", async () => {
    loginAs("ARBITER", "stranger-id");
    const res = await call(route);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });

  test("nonexistent tournament → 404 notFound", async () => {
    loginAs("ARBITER", "owner-id");
    mockTournamentFindUnique.mockResolvedValue(null as never);
    const res = await call(route);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "notFound" });
  });
});

describe.each(routes.filter((r) => r.tier === "config"))(
  "$name — config permission tier",
  (route) => {
    test("OPERATIONS collaborator → 403 requiresFullAccess", async () => {
      loginAs("ARBITER", "collab-id");
      mockCollaboratorFindUnique.mockResolvedValue({
        id: "c1",
        tournamentId: "t1",
        userId: "collab-id",
        permission: "OPERATIONS",
      } as never);
      const res = await call(route);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "requiresFullAccess" });
    });
  }
);

describe("tier documentation pins (current behavior)", () => {
  test("DELETE /backups/[backupId]: an OPERATIONS collaborator CAN delete a restore point (no config gate — unlike restore POST)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({
      id: "c1",
      tournamentId: "t1",
      userId: "collab-id",
      permission: "OPERATIONS",
    } as never);
    vi.mocked(db.tournamentBackup.findUnique).mockResolvedValue({
      tournamentId: "t1",
    } as never);
    const handler = (await import("../backups/[backupId]/route")).DELETE as Handler;
    const res = (await handler(guardedRequest(), { params: backupParams })) as MockResponse;
    expect(res.status).toBe(200);
    expect(db.tournamentBackup.delete).toHaveBeenCalledWith({ where: { id: "b1" } });
  });

  test("PATCH /rounds/[n] reopen action requires CONFIG permission (OPERATIONS blocked)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({
      id: "c1",
      tournamentId: "t1",
      userId: "collab-id",
      permission: "OPERATIONS",
    } as never);
    vi.mocked(db.round.findUnique).mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      status: "COMPLETED",
      pairings: [],
    } as never);
    const handler = (await import("../rounds/[roundNumber]/route")).PATCH as Handler;
    const res = (await handler(
      {
        url: "http://localhost/api/tournaments/t1/rounds/2",
        json: () => Promise.resolve({ action: "reopen" }),
        headers: { get: () => null },
      } as unknown as Request,
      { params: roundParams }
    )) as MockResponse;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "requiresFullAccess" });
  });
});

describe("backups/[backupId] — cross-tournament IDOR", () => {
  test.each(["GET", "POST", "DELETE"] as const)(
    "%s with a backup row belonging to ANOTHER tournament → 404, no side effects",
    async (method) => {
      loginAs("ARBITER", "owner-id");
      vi.mocked(db.tournamentBackup.findUnique).mockResolvedValue({
        id: "b1",
        tournamentId: "OTHER",
        data: {},
        createdAt: new Date(),
      } as never);
      const mod = await import("../backups/[backupId]/route");
      const handler = mod[method] as Handler;
      const res = (await handler(guardedRequest(), { params: backupParams })) as MockResponse;
      expect(res.status).toBe(404);
      expect(db.tournamentBackup.delete).not.toHaveBeenCalled();
      expect(db.$transaction).not.toHaveBeenCalled();
    }
  );
});
