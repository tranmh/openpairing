/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BEHAVIORAL auth matrix for the registrations surface (Batch 16 pattern —
 * real @/lib/auth-helpers, only @/lib/auth and @/lib/db mocked). Covers:
 *
 *   - GET  /registrations                  (strict MUTATION guard on a GET:
 *     registrant PII — docs/plans/arbiter-read-only-access.md excludes
 *     registrations from the read tier, so foreign arbiters get 403 here)
 *   - PATCH /registrations/[registrationId]
 *   - POST  /registrations/bulk
 *
 * Scenarios: unauthenticated 401, stale-JWT 401, PLAYER/VIEWER 403, foreign
 * ARBITER 403 (never READ_ONLY), nonexistent tournament 404 — with exact
 * { error } bodies. Bodies are rejecting json() payloads, pinning
 * guard-before-body-parse.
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

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => undefined),
}));

vi.mock("@/lib/email-templates", () => ({
  registrationApprovedEmail: vi.fn(async () => "<html/>"),
  registrationRejectedEmail: vi.fn(async () => "<html/>"),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "https://example.test"),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    registration: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    player: { aggregate: vi.fn(), create: vi.fn() },
    round: { count: vi.fn() },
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

function guardedRequest(): Request {
  return {
    url: "http://localhost/api/tournaments/t1/registrations",
    json: () => Promise.reject(new Error("body must not be parsed before the auth guard")),
    headers: { get: () => null },
  } as unknown as Request;
}

const idParams = Promise.resolve({ id: "t1" });
const regParams = Promise.resolve({ id: "t1", registrationId: "reg-1" });

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({ user: { id, role, email: "c@x", name: "C" } } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
});

const guardedRoutes: Array<{
  name: string;
  load: () => Promise<Handler>;
  params: Promise<Record<string, string>>;
}> = [
  {
    name: "GET /registrations (strict guard — registrant PII)",
    load: async () => (await import("../route")).GET as Handler,
    params: idParams,
  },
  {
    name: "PATCH /registrations/[registrationId]",
    load: async () => (await import("../[registrationId]/route")).PATCH as Handler,
    params: regParams,
  },
  {
    name: "POST /registrations/bulk",
    load: async () => (await import("../bulk/route")).POST as Handler,
    params: idParams,
  },
];

async function call(route: (typeof guardedRoutes)[number]): Promise<MockResponse> {
  const handler = await route.load();
  return (await handler(guardedRequest(), { params: route.params })) as MockResponse;
}

describe.each(guardedRoutes)("$name — guard chain", (route) => {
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

  test("foreign ARBITER → 403 forbidden (registrations are excluded from the read-only tier)", async () => {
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

describe("positive controls", () => {
  test("owner PASSES the guard on GET /registrations (200 with rows)", async () => {
    loginAs("ARBITER", "owner-id");
    vi.mocked(db.registration.findMany).mockResolvedValue([{ id: "reg-1" }] as never);
    const { GET } = await import("../route");
    const res = (await GET(guardedRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: "reg-1" }]);
  });

  test("GET /registrations passes a whitelisted ?status filter through to the query and ignores junk", async () => {
    loginAs("ARBITER", "owner-id");
    const findMany = vi.mocked(db.registration.findMany).mockResolvedValue([] as never);
    const { GET } = await import("../route");

    const reqFor = (qs: string) =>
      ({
        url: `http://localhost/api/tournaments/t1/registrations${qs}`,
        json: () => Promise.reject(new Error("no body on GET")),
        headers: { get: () => null },
      }) as unknown as Request;

    await GET(reqFor("?status=PENDING"), { params: idParams });
    expect((findMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      tournamentId: "t1",
      status: "PENDING",
    });

    // Junk status must NOT reach the query (no Prisma enum crash, no filter).
    await GET(reqFor("?status=EVIL"), { params: idParams });
    expect((findMany.mock.calls[1]![0] as { where: unknown }).where).toEqual({
      tournamentId: "t1",
    });
  });
});
