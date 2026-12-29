/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-013 exposing suite: GET /api/tournaments/[id]/players grants the
 * read-only tier (foreign ARBITER via requireTournamentReadAccess) and used
 * to return every Player column verbatim — including `email` (contact PII),
 * `registeredBy` (registrant name/email — the exact PII the registrations
 * GET keeps its strict mutation guard for) and `claimCode` (profile-claim
 * credential component). That is the same invariant BUG-009 fixed on
 * GET /api/tournaments/[id]: the read-only trade-off covers names / birth
 * years / ratings only (docs/plans/arbiter-read-only-access.md).
 *
 * Runs the REAL auth-helpers (only @/lib/auth and @/lib/db mocked) so the
 * READ_ONLY branch is exercised behaviorally, not source-grepped.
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

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockCollaboratorFindUnique = vi.mocked(db.tournamentCollaborator.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);

type MockResponse = { status: number; body: unknown };

const params = Promise.resolve({ id: "t1" });

const PLAYER_ROW = {
  id: "p1",
  tournamentId: "t1",
  name: "Alice Adams",
  startingRank: 1,
  ratingNational: 1900,
  ratingInternational: 2000,
  birthDate: null,
  club: "SC Test",
  active: true,
  // The secret-bearing fields the read-only tier must never see:
  email: "alice@example.com",
  registeredBy: { name: "Parent Adams", email: "parent@example.com", relationship: "PARENT" },
  claimCode: "ABC123",
  staffRemark: "Pays the entry fee on site",
  // The public remark is public anyway: the read-only tier keeps it.
  publicRemark: "Arrives in round 2",
};

function loginAs(role: string, id: string) {
  mockAuth.mockResolvedValue({ user: { id, role, email: "c@x", name: "C" } } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

async function callGet(): Promise<MockResponse> {
  const { GET } = await import("../route");
  return (await GET({} as Request, { params })) as MockResponse;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue({ id: "t1", createdById: "owner-id" } as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
  mockPlayerFindMany.mockResolvedValue([PLAYER_ROW] as never);
});

describe("GET /api/tournaments/[id]/players — read-only PII stripping (BUG-013)", () => {
  test("foreign ARBITER (READ_ONLY) gets players WITHOUT email/registeredBy/claimCode", async () => {
    loginAs("ARBITER", "stranger-id");
    const res = await callGet();
    expect(res.status).toBe(200);
    const players = res.body as Array<Record<string, unknown>>;
    expect(players).toHaveLength(1);
    expect(players[0]).not.toHaveProperty("email");
    expect(players[0]).not.toHaveProperty("registeredBy");
    expect(players[0]).not.toHaveProperty("claimCode");
    expect(players[0]).not.toHaveProperty("staffRemark");
    expect(JSON.stringify(players)).not.toContain("entry fee on site");
    // The documented read-only payload (names / ratings / birth data) survives.
    expect(players[0]).toMatchObject({
      id: "p1",
      name: "Alice Adams",
      startingRank: 1,
      ratingNational: 1900,
      ratingInternational: 2000,
      club: "SC Test",
      publicRemark: "Arrives in round 2",
    });
  });

  test("owner gets the full player rows (sanitizer only fires for READ_ONLY)", async () => {
    loginAs("ARBITER", "owner-id");
    const res = await callGet();
    expect(res.status).toBe(200);
    const players = res.body as Array<Record<string, unknown>>;
    expect(players[0]).toMatchObject({
      email: "alice@example.com",
      claimCode: "ABC123",
      staffRemark: "Pays the entry fee on site",
    });
    expect(players[0].registeredBy).toEqual(PLAYER_ROW.registeredBy);
  });

  test("ADMIN gets the full player rows (OWNER-tier access, not READ_ONLY)", async () => {
    loginAs("ADMIN", "some-admin");
    const res = await callGet();
    expect(res.status).toBe(200);
    const players = res.body as Array<Record<string, unknown>>;
    expect(players[0]).toHaveProperty("email", "alice@example.com");
    expect(players[0]).toHaveProperty("claimCode", "ABC123");
    expect(players[0]).toHaveProperty("staffRemark", "Pays the entry fee on site");
  });

  test("FULL collaborator gets the full player rows", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({ permission: "FULL" } as never);
    const res = await callGet();
    expect(res.status).toBe(200);
    const players = res.body as Array<Record<string, unknown>>;
    expect(players[0]).toHaveProperty("email", "alice@example.com");
    expect(players[0]).toHaveProperty("staffRemark", "Pays the entry fee on site");
  });

  test("OPERATIONS collaborator sees the staff remark (tournament staff)", async () => {
    loginAs("ARBITER", "collab-id");
    mockCollaboratorFindUnique.mockResolvedValue({ permission: "OPERATIONS" } as never);
    const res = await callGet();
    expect(res.status).toBe(200);
    const players = res.body as Array<Record<string, unknown>>;
    expect(players[0]).toHaveProperty("staffRemark", "Pays the entry fee on site");
  });

  test("PLAYER role stays 403 (read tier is manage-tier only)", async () => {
    loginAs("PLAYER", "player-id");
    const res = await callGet();
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
  });

  test("unauthenticated stays 401", async () => {
    mockAuth.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthorized" });
  });
});
