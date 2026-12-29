/**
 * RISK-031 (Batch 20 extension) — check-in mirror of the portal/results
 * email-case lockout documented in Batch 19.
 *
 * POST /check-in authorizes via `player.email !== email` where `email` is
 * the ALWAYS-lowercased portal cookie value and Player.email is stored
 * verbatim from registration. A player who registered as "Alice@Web.de"
 * holds a valid cookie but every check-in tap answers 403
 * playerNotLinkedToEmail.
 *
 * `it.fails` documents the bug until the RISK-031 triage decision
 * (normalize Player.email at write sites + backfill, or compare
 * case-insensitively) flips it.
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

const mockFindPlayer = vi.fn();
const mockCreateCheckIn = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: (...a: unknown[]) => mockFindPlayer(...a) },
    checkIn: {
      findUnique: vi.fn(async () => null),
      create: (...a: unknown[]) => mockCreateCheckIn(...a),
    },
  },
}));

vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(async () => ({
    id: "t1",
    publicSlug: "open-2026",
    checkInEnabled: true,
  })),
}));

vi.mock("@/lib/portal-auth", () => ({
  // The cookie helper ALWAYS lowercases+trims — this is the real contract.
  getPortalEmail: vi.fn(async () => "alice@web.de"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockFindPlayer.mockResolvedValue({
    id: "p1",
    tournamentId: "t1",
    email: "Alice@Web.de", // stored verbatim from the registration form
  });
  mockCreateCheckIn.mockResolvedValue({
    id: "c1",
    playerId: "p1",
    tournamentId: "t1",
    method: "MAGIC_LINK",
  });
});

async function callPost() {
  const { POST } = await import("../route");
  return (await POST(
    { json: async () => ({ playerId: "p1" }) } as unknown as Request,
    { params: Promise.resolve({ slugOrId: "open-2026" }) },
  )) as unknown as { status: number; body: { error?: string } };
}

describe("POST /check-in — RISK-031 email case-mismatch lockout", () => {
  it(
    "a player who registered with a mixed-case email must be able to check in",
    async () => {
      const res = await callPost();

      // DESIRED: 201 — the lowercased cookie email still authorizes the
      // verbatim "Alice@Web.de" Player row. TODAY: strict !== → 403.
      expect(res.status).toBe(201);
      expect(mockCreateCheckIn).toHaveBeenCalledTimes(1);
    },
  );
});
