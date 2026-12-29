/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/tournaments/[id] secret stripping for READ_ONLY (foreign-arbiter)
 * callers — behavioral version of the contract in
 * docs/plans/arbiter-read-only-access.md:
 *
 *   "Secret stripping: the root GET removes registrationToken and
 *    createdBy.email from the payload when access === READ_ONLY."
 *   "Registrant and collaborator emails stay protected."
 *   Accepted trade-off exposes only "names, birth years, ratings".
 *
 * The route includes `players: true`, and Player rows carry three fields the
 * plan protects or never traded off:
 *   - email        (player's contact email — not in the accepted trade-off)
 *   - registeredBy (JSON with the REGISTRANT's name/email — the exact PII the
 *                   plan keeps the registrations route strict for)
 *   - claimCode    (6-char profile-claim credential component; paired with
 *                   the on-file email it is the full by-code claim input)
 *
 * BUG-009: these were returned verbatim to READ_ONLY callers.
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
  createAutoBackup: vi.fn(),
}));

vi.mock("@/lib/images/service", () => ({
  deleteAllTournamentImages: vi.fn(),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    round: { count: vi.fn(), findFirst: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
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

const SENSITIVE_PLAYER = {
  id: "p1",
  name: "Anna Schmidt",
  email: "anna@example.com",
  registeredBy: { name: "Parent Schmidt", email: "parent@example.com", relationship: "PARENT" },
  claimCode: "ABC123",
  staffRemark: "Parent pays on site",
  publicRemark: "Late arrival round 1",
  ratingNational: 1900,
  ratingInternational: 1950,
  birthDate: new Date("2010-04-01"),
  startingRank: 1,
  active: true,
};

const FULL_TOURNAMENT = {
  id: "t1",
  name: "Open 2026",
  createdById: "owner-id",
  registrationToken: "secret-registration-token",
  publicSlug: "open-2026",
  createdBy: { name: "Owner", email: "owner@example.com" },
  players: [SENSITIVE_PLAYER],
  teams: [],
  roundsList: [],
  tiebreakConfigs: [],
};

function loginAs(role: string, id: string) {
  mockAuth.mockResolvedValue({
    user: { id, role, email: "c@x", name: "C" },
  } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournamentFindUnique.mockResolvedValue(FULL_TOURNAMENT as never);
  mockCollaboratorFindUnique.mockResolvedValue(null as never);
});

const idParams = Promise.resolve({ id: "t1" });
const request = { url: "http://localhost/api/tournaments/t1" } as Request;

async function getAsForeignArbiter(): Promise<Record<string, unknown>> {
  loginAs("ARBITER", "stranger-id");
  const { GET } = await import("../route");
  const res = (await GET(request, { params: idParams })) as MockResponse;
  expect(res.status).toBe(200);
  return res.body as Record<string, unknown>;
}

describe("GET / — READ_ONLY (foreign arbiter) secret stripping", () => {
  test("strips registrationToken and the owner's email (shipped contract)", async () => {
    const body = await getAsForeignArbiter();
    expect(body.registrationToken).toBeUndefined();
    expect((body.createdBy as Record<string, unknown>).email).toBeUndefined();
    expect((body.createdBy as Record<string, unknown>).name).toBe("Owner");
  });

  test("strips player contact email (not part of the accepted read-only trade-off)", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.email).toBeUndefined();
  });

  test("strips registeredBy (registrant PII — the plan keeps registrations strict for exactly this)", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.registeredBy).toBeUndefined();
  });

  test("strips claimCode (profile-claim credential component)", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.claimCode).toBeUndefined();
  });

  test("strips staffRemark (tournament staff only)", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player).not.toHaveProperty("staffRemark");
    expect(JSON.stringify(body)).not.toContain("pays on site");
  });

  test("keeps the public remark", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.publicRemark).toBe("Late arrival round 1");
  });

  test("keeps the traded-off player fields (name, ratings, birth date, rank)", async () => {
    const body = await getAsForeignArbiter();
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.name).toBe("Anna Schmidt");
    expect(player.ratingNational).toBe(1900);
    expect(player.ratingInternational).toBe(1950);
    expect(player.birthDate).toEqual(new Date("2010-04-01"));
    expect(player.startingRank).toBe(1);
  });
});

describe("GET / — owner keeps the full payload", () => {
  test("owner still receives registrationToken, owner email, and player PII", async () => {
    loginAs("ARBITER", "owner-id");
    const { GET } = await import("../route");
    const res = (await GET(request, { params: idParams })) as MockResponse;
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    expect(body.registrationToken).toBe("secret-registration-token");
    expect((body.createdBy as Record<string, unknown>).email).toBe("owner@example.com");
    const player = (body.players as Array<Record<string, unknown>>)[0];
    expect(player.email).toBe("anna@example.com");
    expect(player.claimCode).toBe("ABC123");
    expect(player.staffRemark).toBe("Parent pays on site");
    expect(player.registeredBy).toEqual({
      name: "Parent Schmidt",
      email: "parent@example.com",
      relationship: "PARENT",
    });
  });
});

describe("GET / — defined order of the included lists (finding 102)", () => {
  test("players and teams come in starting-list order, id breaking a tie", async () => {
    await getAsForeignArbiter();
    // The guard reads the tournament first; the route's own read is the one with `include`.
    const args = mockTournamentFindUnique.mock.calls.map(([a]) => a as { include?: Record<string, unknown> }).find((a) => a.include)!;
    expect(args).toBeDefined();
    const include = args.include as Record<string, unknown>;
    expect(include.players).toEqual({ orderBy: [{ startingRank: "asc" }, { id: "asc" }] });
    expect(include.teams).toEqual({ orderBy: [{ startingRank: "asc" }, { id: "asc" }] });
  });
});
