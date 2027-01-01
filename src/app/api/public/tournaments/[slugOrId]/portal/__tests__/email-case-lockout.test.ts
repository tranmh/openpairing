/**
 * RISK-031 (Batch 20 extension) — portal GET mirror of the results-route
 * email-case lockout documented in Batch 19.
 *
 * getPortalEmail() lowercases + trims the cookie email, but Player.email is
 * stored VERBATIM from registration. Portal GET queries
 * `db.player.findMany({ where: { email, tournamentId } })` — a case-
 * sensitive equality — so a player who registered as "Alice@Web.de" gets a
 * working magic link + valid cookie and then an EMPTY portal: no players,
 * no pairings, no bye UI, no check-in button.
 *
 * These tests simulate the DB's case-sensitive match and assert the
 * DESIRED behavior (the player's row is visible). They fail today —
 * `it.fails` documents the bug until the RISK-031 triage decision
 * (normalize Player.email at every write site + backfill, or compare
 * case-insensitively everywhere) flips them.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const PLAYER_ROW = {
  id: "player-1",
  name: "Alice",
  email: "Alice@Web.de", // stored verbatim from the registration form
  tournamentId: "tournament-A",
  active: true,
  ratingNational: 0,
  ratingInternational: 0,
};

/**
 * Simulates Postgres: a plain string is an exact-case match; Prisma's
 * `{ equals, mode: "insensitive" }` compares case-insensitively.
 */
const mockPlayerFindMany = vi.fn(
  async (args: { where?: { email?: string | { equals: string; mode?: string } } }) => {
    const e = args?.where?.email;
    const hit =
      typeof e === "string"
        ? e === PLAYER_ROW.email
        : !!e && (e.mode === "insensitive" ? e.equals.toLowerCase() === PLAYER_ROW.email.toLowerCase() : e.equals === PLAYER_ROW.email);
    return hit ? [PLAYER_ROW] : [];
  },
);

vi.mock("@/lib/fees/load", () => ({ loadOwnFees: async () => new Map() }));
vi.mock("@/lib/db", () => ({
  db: {
    registration: { findMany: vi.fn(async () => []) },
    player: { findMany: (...a: unknown[]) => mockPlayerFindMany(...(a as [never])) },
    round: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    pairing: { findMany: vi.fn(async () => []) },
    roundSchedule: { findMany: vi.fn(async () => []) },
    prizeConfig: { findMany: vi.fn(async () => []) },
    categoryConfig: { findMany: vi.fn(async () => []) },
    excludedRound: { findMany: vi.fn(async () => []) },
    highlight: { findMany: vi.fn(async () => []) },
  },
}));

vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(async () => ({
    id: "tournament-A",
    name: "Open A",
    type: "SWISS",
    rounds: 5,
    registrationOpen: true,
    registrationDeadline: null,
    checkInEnabled: true,
    resultEntryMode: "ARBITER_ONLY",
    status: "IN_PROGRESS",
    rulesText: null,
    rulesUrl: null,
    rulesVersion: null,
    privacyVersion: null,
    entryFeeAmount: null,
    prizeCurrency: "EUR",
    byeRequestCutoffHours: 24,
  })),
}));

vi.mock("@/lib/portal-auth", () => ({
  // The cookie helper ALWAYS lowercases+trims — this is the real contract.
  getPortalEmail: vi.fn(async () => "alice@web.de"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: vi.fn(async () => null),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

async function callGet() {
  const { GET } = await import("../route");
  return (await GET({} as Request, {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as {
    status: number;
    body: { players: Array<{ id: string }> };
  };
}

describe("GET /portal — RISK-031 email case-mismatch lockout", () => {
  it(
    "a player who registered with a mixed-case email must still see their own portal",
    async () => {
      const res = await callGet();

      expect(res.status).toBe(200);
      // DESIRED: the lowercased cookie email still finds the verbatim
      // "Alice@Web.de" Player row. TODAY: exact-match query → empty portal.
      expect(res.body.players).toHaveLength(1);
      expect(res.body.players[0].id).toBe("player-1");
    },
  );
});
