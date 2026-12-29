/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeAll, beforeEach } from "vitest";

/**
 * BEHAVIORAL auth matrix for every mutating handler under
 * /api/tournaments/[id] (core batch scope). The pre-existing suites
 * (route-auth, ownership-checks, config-permission-guards, collaborator-routes,
 * danger-zone-routes) are static source-grep pins — they verify the guard is
 * *mentioned*, not that it *fires*. This suite runs the real
 * `requireTournamentAccess` / `requireConfigPermission` /
 * `requireOwnerPermission` from @/lib/auth-helpers (only @/lib/auth and
 * @/lib/db are mocked) against every handler:
 *
 *   - unauthenticated              → 401 { error: "unauthorized" }
 *   - stale JWT (user row gone)    → 401 { error: "sessionInvalid" }
 *   - PLAYER role                  → 403 { error: "forbidden" }
 *   - foreign ARBITER (IDOR)       → 403 { error: "forbidden" }  (mutation
 *     guard must NEVER grant READ_ONLY — docs/plans/arbiter-read-only-access.md)
 *   - nonexistent tournament       → 404 { error: "notFound" }
 *   - OPERATIONS collaborator      → 403 requiresFullAccess / requiresOwner
 *   - FULL collaborator, owner op  → 403 { error: "requiresOwner" }
 *
 * Every request body is a REJECTING json() — if any handler ever starts
 * parsing the body before its guard chain, the auth scenarios flip from
 * 401/403/404 to 500 and this suite fails (guard-before-body-parse pin, H4).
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
  tournament: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  tournamentCollaborator: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  round: { deleteMany: vi.fn() },
  forbiddenPair: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
  registration: { deleteMany: vi.fn() },
  checkIn: { deleteMany: vi.fn() },
  magicLinkToken: { deleteMany: vi.fn() },
  tiebreakConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  categoryConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), create: vi.fn(), createMany: vi.fn() },
  prizeConfig: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  roundSchedule: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() },
  reportLayout: { createMany: vi.fn() },
  player: { create: vi.fn() },
  team: { create: vi.fn() },
  teamMember: { create: vi.fn() },
  pairing: { create: vi.fn() },
  teamPairing: { create: vi.fn() },
  boardPairing: { create: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    tournamentCollaborator: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    round: { count: vi.fn(), findFirst: vi.fn() },
    player: { findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
    team: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    categoryConfig: { findMany: vi.fn() },
    prizeConfig: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    reportLayout: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    forbiddenPair: { findMany: vi.fn() },
    registration: { count: vi.fn() },
    checkIn: { count: vi.fn() },
    pairing: { count: vi.fn() },
    teamPairing: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockCollaboratorFindUnique = vi.mocked(db.tournamentCollaborator.findUnique);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body?: unknown };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

const TOURNAMENT = { id: "t1", createdById: "owner-id", publicSlug: "my-slug" };

/** Request whose body must never be read in an auth-failure scenario. */
function guardedRequest(url = "http://localhost/api/tournaments/t1"): Request {
  return {
    url,
    json: () => Promise.reject(new Error("body must not be parsed before the auth guard")),
    headers: { get: () => null },
  } as unknown as Request;
}

function jsonRequest(body: unknown, url = "http://localhost/api/tournaments/t1"): Request {
  return {
    url,
    json: () => Promise.resolve(body),
    headers: { get: () => null },
  } as unknown as Request;
}

const idParams = Promise.resolve({ id: "t1" });
const collabParams = Promise.resolve({ id: "t1", collaboratorId: "c1" });
const layoutParams = Promise.resolve({ id: "t1", layoutId: "l1" });

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({
    user: { id, role, email: "c@x", name: "C" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id,
    role,
    email: "c@x",
    name: "C",
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
  mockTransaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (tx: unknown) => unknown)(txMock);
    if (Array.isArray(arg)) return Promise.all(arg);
    return arg;
  });
});

/** Every in-scope mutating handler + which secondary guard it must enforce. */
const mutatingRoutes: Array<{
  name: string;
  load: () => Promise<Handler>;
  params: Promise<Record<string, string>>;
  guard: "config" | "owner" | "row-then-owner";
}> = [
  { name: "PUT /", load: async () => (await import("../route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "DELETE /", load: async () => (await import("../route")).DELETE as Handler, params: idParams, guard: "owner" },
  { name: "POST /reset", load: async () => (await import("../reset/route")).POST as Handler, params: idParams, guard: "owner" },
  { name: "POST /restore", load: async () => (await import("../restore/route")).POST as Handler, params: idParams, guard: "config" },
  { name: "POST /copy", load: async () => (await import("../copy/route")).POST as Handler, params: idParams, guard: "config" },
  { name: "POST /split", load: async () => (await import("../split/route")).POST as Handler, params: idParams, guard: "config" },
  { name: "POST /collaborators", load: async () => (await import("../collaborators/route")).POST as Handler, params: idParams, guard: "owner" },
  { name: "PUT /collaborators/[collaboratorId]", load: async () => (await import("../collaborators/[collaboratorId]/route")).PUT as Handler, params: collabParams, guard: "owner" },
  { name: "DELETE /collaborators/[collaboratorId]", load: async () => (await import("../collaborators/[collaboratorId]/route")).DELETE as Handler, params: collabParams, guard: "row-then-owner" },
  { name: "POST /invite-token", load: async () => (await import("../invite-token/route")).POST as Handler, params: idParams, guard: "config" },
  { name: "DELETE /invite-token", load: async () => (await import("../invite-token/route")).DELETE as Handler, params: idParams, guard: "config" },
  { name: "PUT /tiebreaks", load: async () => (await import("../tiebreaks/route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "PUT /categories", load: async () => (await import("../categories/route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "PUT /prizes", load: async () => (await import("../prizes/route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "PUT /schedule", load: async () => (await import("../schedule/route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "PUT /forbidden-pairs", load: async () => (await import("../forbidden-pairs/route")).PUT as Handler, params: idParams, guard: "config" },
  { name: "POST /report-layouts", load: async () => (await import("../report-layouts/route")).POST as Handler, params: idParams, guard: "config" },
  { name: "PATCH /report-layouts/[layoutId]", load: async () => (await import("../report-layouts/[layoutId]/route")).PATCH as Handler, params: layoutParams, guard: "config" },
  { name: "DELETE /report-layouts/[layoutId]", load: async () => (await import("../report-layouts/[layoutId]/route")).DELETE as Handler, params: layoutParams, guard: "config" },
];

// Importing a route handler pulls in its whole dependency graph; when the full
// suite saturates the machine the transform can exceed the 5s test timeout, so
// warm the module cache up front (imports inside tests then resolve instantly).
beforeAll(async () => {
  await Promise.all(mutatingRoutes.map((route) => route.load()));
}, 120_000);

async function call(route: (typeof mutatingRoutes)[number]): Promise<MockResponse> {
  const handler = await route.load();
  return (await handler(guardedRequest(), { params: route.params })) as MockResponse;
}

describe.each(mutatingRoutes)("$name — mutation guard chain", (route) => {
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

  test("VIEWER → 403 forbidden", async () => {
    loginAs("VIEWER");
    const res = await call(route);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });

  test("foreign ARBITER (no collaborator row) → 403 forbidden, never READ_ONLY", async () => {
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

describe.each(mutatingRoutes.filter((r) => r.guard !== "row-then-owner"))(
  "$name — collaborator permission tiers",
  (route) => {
    test(`OPERATIONS collaborator → 403 ${route.guard === "config" ? "requiresFullAccess" : "requiresOwner"}`, async () => {
      loginAs("ARBITER", "collab-id");
      mockCollaboratorFindUnique.mockResolvedValue({ permission: "OPERATIONS" } as never);
      const res = await call(route);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: route.guard === "config" ? "requiresFullAccess" : "requiresOwner",
      });
    });
  },
);

describe.each(mutatingRoutes.filter((r) => r.guard === "owner"))(
  "$name — FULL collaborator blocked from owner-only ops",
  (route) => {
    test("FULL collaborator → 403 requiresOwner", async () => {
      loginAs("ARBITER", "collab-id");
      mockCollaboratorFindUnique.mockResolvedValue({ permission: "FULL" } as never);
      const res = await call(route);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "requiresOwner" });
    });
  },
);

describe("DELETE /collaborators/[collaboratorId] — self-removal exception", () => {
  function collabRow(userId: string) {
    return { id: "c1", tournamentId: "t1", userId, permission: "FULL" };
  }

  test("FULL collaborator may remove THEMSELVES (200)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockImplementation((async (args: { where?: Record<string, unknown> }) => {
      if (args?.where && "id" in args.where) return collabRow("collab-id") as never;
      return { permission: "FULL" } as never; // the caller's own permission row
    }) as never);
    const { DELETE } = await import("../collaborators/[collaboratorId]/route");
    const res = (await DELETE(guardedRequest(), { params: collabParams })) as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(txMock.tournamentCollaborator.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
  });

  test("FULL collaborator may NOT remove someone else → 403 requiresOwner", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockImplementation((async (args: { where?: Record<string, unknown> }) => {
      if (args?.where && "id" in args.where) return collabRow("someone-else") as never;
      return { permission: "FULL" } as never;
    }) as never);
    const { DELETE } = await import("../collaborators/[collaboratorId]/route");
    const res = (await DELETE(guardedRequest(), { params: collabParams })) as MockResponse;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "requiresOwner" });
    expect(txMock.tournamentCollaborator.delete).not.toHaveBeenCalled();
  });

  test("collaborator row of ANOTHER tournament → 404 (cross-tournament IDOR)", async () => {
    loginAs("ARBITER", "owner-id");
    mockCollaboratorFindUnique.mockImplementation((async (args: { where?: Record<string, unknown> }) => {
      if (args?.where && "id" in args.where) {
        return { id: "c1", tournamentId: "OTHER-tournament", userId: "x", permission: "FULL" } as never;
      }
      return null as never;
    }) as never);
    const { DELETE } = await import("../collaborators/[collaboratorId]/route");
    const res = (await DELETE(guardedRequest(), { params: collabParams })) as MockResponse;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "collaboratorNotFound" });
    expect(txMock.tournamentCollaborator.delete).not.toHaveBeenCalled();
  });
});

describe("strict GET routes (secret-bearing) keep the mutation guard behaviorally", () => {
  test("GET /collaborators as foreign ARBITER → 403 (emails protected from read-only tier)", async () => {
    loginAs("ARBITER", "stranger-id");
    const { GET } = await import("../collaborators/route");
    const res = (await GET(guardedRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });

  test("GET /audit as foreign ARBITER → 403 (excluded from read tier)", async () => {
    loginAs("ARBITER", "stranger-id");
    const { GET } = await import("../audit/route");
    const res = (await GET(guardedRequest("http://localhost/api/tournaments/t1/audit"), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });
});

describe("positive controls — the matrix is not vacuously 403", () => {
  test("FULL collaborator PASSES the config guard (PUT /tiebreaks with empty config → 200)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({ permission: "FULL" } as never);
    vi.mocked(db.tiebreakConfig.findMany).mockResolvedValue([] as never);
    const { PUT } = await import("../tiebreaks/route");
    const res = (await PUT(jsonRequest({ tiebreaks: [] }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(200);
    expect(txMock.tiebreakConfig.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
  });

  test("foreign ADMIN gets OWNER access (POST /reset passes guards, fails only on slug) ", async () => {
    loginAs("ADMIN", "some-admin");
    const { POST } = await import("../reset/route");
    const res = (await POST(jsonRequest({ confirmSlug: "wrong-slug" }), {
      params: idParams,
    })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugDoesNotMatch" });
  });
});
