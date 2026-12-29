/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BEHAVIORAL auth matrix for every mutating handler under
 * /api/tournaments/[id]/players — the Batch 16 pattern
 * (src/app/api/tournaments/[id]/__tests__/mutation-auth.test.ts): the
 * pre-existing suites here stub requireTournamentAccess away, so a broken
 * guard chain would never fail them. This suite runs the REAL auth-helpers
 * (only @/lib/auth and @/lib/db mocked) against every handler:
 *
 *   - unauthenticated              → 401 { error: "unauthorized" }
 *   - stale JWT (user row gone)    → 401 { error: "sessionInvalid" }
 *   - PLAYER role                  → 403 { error: "forbidden" }
 *   - VIEWER role                  → 403 { error: "forbidden" }
 *   - foreign ARBITER (IDOR)       → 403 { error: "forbidden" }  (the mutation
 *     guard must NEVER grant READ_ONLY — docs/plans/arbiter-read-only-access.md)
 *   - nonexistent tournament       → 404 { error: "notFound" }
 *
 * Every request body (except /move, see below) is a REJECTING json() — if a
 * handler ever starts parsing the body before its guard chain, the auth
 * scenarios flip from 401/403/404 to 500 and this suite fails.
 *
 * /move deliberately parses + Zod-validates the body BEFORE the two access
 * checks (source + destination) so a malformed request fails fast — that
 * ordering is pinned separately at the bottom, and the matrix feeds /move a
 * schema-valid body so its guard chain is still exercised.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue("backup-1"),
}));

vi.mock("@/lib/audit", () => ({
  AUDIT_SAMPLE_CAP: 20,
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    player: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      aggregate: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    round: { count: vi.fn(), findFirst: vi.fn() },
    pairing: { count: vi.fn() },
    ratingList: { findUnique: vi.fn() },
    ratingListEntry: { findMany: vi.fn() },
    teamMember: { deleteMany: vi.fn() },
    forbiddenPair: { deleteMany: vi.fn() },
    excludedRound: { deleteMany: vi.fn() },
    checkIn: { deleteMany: vi.fn() },
    registration: { updateMany: vi.fn() },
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

/** Request whose body must never be read in an auth-failure scenario. */
function guardedRequest(): Request {
  return {
    url: "http://localhost/api/tournaments/t1/players",
    json: () => Promise.reject(new Error("body must not be parsed before the auth guard")),
    headers: { get: () => null },
  } as unknown as Request;
}

function jsonRequest(body: unknown): Request {
  return {
    url: "http://localhost/api/tournaments/t1/players",
    json: () => Promise.resolve(body),
    headers: { get: () => null },
  } as unknown as Request;
}

const idParams = Promise.resolve({ id: "t1" });
const playerParams = Promise.resolve({ id: "t1", playerId: "p1" });

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({ user: { id, role, email: "c@x", name: "C" } } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
});

/**
 * Every mutating players handler. `request` defaults to the rejecting body;
 * /move needs a schema-valid body because it parses before the guard.
 */
const mutatingRoutes: Array<{
  name: string;
  load: () => Promise<Handler>;
  params: Promise<Record<string, string>>;
  request?: () => Request;
}> = [
  { name: "POST /players", load: async () => (await import("../route")).POST as Handler, params: idParams },
  { name: "DELETE /players", load: async () => (await import("../route")).DELETE as Handler, params: idParams },
  { name: "PUT /players/[playerId]", load: async () => (await import("../[playerId]/route")).PUT as Handler, params: playerParams },
  { name: "PATCH /players/[playerId]", load: async () => (await import("../[playerId]/route")).PATCH as Handler, params: playerParams },
  { name: "DELETE /players/[playerId]", load: async () => (await import("../[playerId]/route")).DELETE as Handler, params: playerParams },
  { name: "POST /players/bulk", load: async () => (await import("../bulk/route")).POST as Handler, params: idParams },
  { name: "PATCH /players/bulk-active", load: async () => (await import("../bulk-active/route")).PATCH as Handler, params: idParams },
  {
    name: "POST /players/move",
    load: async () => (await import("../move/route")).POST as Handler,
    params: idParams,
    request: () => jsonRequest({ destinationTournamentId: "t2", playerIds: ["p1"] }),
  },
  { name: "POST /players/reset-rating-snapshot", load: async () => (await import("../reset-rating-snapshot/route")).POST as Handler, params: idParams },
  { name: "POST /players/resort", load: async () => (await import("../resort/route")).POST as Handler, params: idParams },
  { name: "PATCH /players/seeding", load: async () => (await import("../seeding/route")).PATCH as Handler, params: idParams },
  { name: "POST /players/update-ratings", load: async () => (await import("../update-ratings/route")).POST as Handler, params: idParams },
];

async function call(route: (typeof mutatingRoutes)[number]): Promise<MockResponse> {
  const handler = await route.load();
  const request = route.request ? route.request() : guardedRequest();
  return (await handler(request, { params: route.params })) as MockResponse;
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

describe("positive controls — the matrix is not vacuously 403", () => {
  test("owner PASSES the guard on POST /players and reaches Zod validation (400 validationFailed)", async () => {
    loginAs("ARBITER", "owner-id");
    const { POST } = await import("../route");
    const res = (await POST(jsonRequest({}), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect((res.body as Record<string, unknown>).error).toBe("validationFailed");
  });

  test("OPERATIONS collaborator PASSES the guard (players are an operations-tier resource)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({ permission: "OPERATIONS" } as never);
    const { POST } = await import("../route");
    const res = (await POST(jsonRequest({}), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400); // past the guard, failed on Zod — not 403
  });
});

describe("POST /players/move — deliberate parse-before-guard ordering", () => {
  test("unauthenticated caller with a Zod-INVALID body gets 400, not 401 (fail-fast is by design)", async () => {
    // Documented in the handler: the body is validated before the two access
    // checks so a malformed request fails fast. Nothing tournament-scoped
    // leaks — Zod runs on the body alone. If this pin breaks because the
    // ordering was flipped to guard-first, update the pin (that would be the
    // conservative ordering), not the handler.
    mockAuth.mockResolvedValue(null as never);
    const { POST } = await import("../move/route");
    const res = (await POST(jsonRequest({ playerIds: [] }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect((res.body as Record<string, unknown>).error).toBe("validationFailed");
  });

  test("destination tournament is guarded too — foreign destination → 403 (cross-tournament IDOR)", async () => {
    // Caller owns the SOURCE (t1) but not the DESTINATION (t2): the second
    // requireTournamentAccess must reject, otherwise players could be pushed
    // into a stranger's tournament.
    loginAs("ARBITER", "owner-id");
    mockTournamentFindUnique.mockImplementation((async (args: { where: { id: string } }) => {
      if (args.where.id === "t1") return TOURNAMENT as never;
      return { id: "t2", createdById: "someone-else" } as never;
    }) as never);
    const { POST } = await import("../move/route");
    const res = (await POST(
      jsonRequest({ destinationTournamentId: "t2", playerIds: ["p1"] }),
      { params: idParams },
    )) as MockResponse;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });
});
