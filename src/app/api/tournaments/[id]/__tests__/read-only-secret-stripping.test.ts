/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/tournaments/[id]: who gets the payload with its secrets. Since
 * docs/plans/one-account.md an account without a grant on the tournament gets
 * nothing at all (403); the owner, collaborators and admins get everything.
 *
 * The route includes `players: true`, and Player rows carry three fields the
 * plan protects or never traded off:
 *   - email        (player's contact email — not in the accepted trade-off)
 *   - registeredBy (JSON with the REGISTRANT's name/email — the exact PII the
 *                   plan keeps the registrations route strict for)
 *   - claimCode    (6-char profile-claim credential component; paired with
 *                   the on-file email it is the full by-code claim input)
 *
 * An account without a grant must never see them.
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

async function getAs(id: string): Promise<MockResponse> {
  loginAs("ARBITER", id);
  const { GET } = await import("../route");
  return (await GET(request, { params: idParams })) as MockResponse;
}

describe("GET / — an account without a grant on the tournament", () => {
  test("403, no word of the payload", async () => {
    const res = await getAs("stranger-id");
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toMatch(/Schmidt|secret-registration-token|ABC123|Open 2026/);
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
    await getAs("owner-id");
    // The guard reads the tournament first; the route's own read is the one with `include`.
    const args = mockTournamentFindUnique.mock.calls.map(([a]) => a as { include?: Record<string, unknown> }).find((a) => a.include)!;
    expect(args).toBeDefined();
    const include = args.include as Record<string, unknown>;
    expect(include.players).toEqual({ orderBy: [{ startingRank: "asc" }, { id: "asc" }] });
    expect(include.teams).toEqual({ orderBy: [{ startingRank: "asc" }, { id: "asc" }] });
  });
});
