/// <reference types="vitest/globals" />
/**
 * RISK-030 (fixed): POST /copy used to maintain its field list by hand and
 * silently DROPPED behavior-affecting tournament config (pairingEngine,
 * pairingAlgorithm, unratedHandling, unratedDefaultRating, wamKo*, the
 * self-service settings, …) — the copy fell back to schema defaults. The
 * route now spreads the shared TOURNAMENT_CLONEABLE_FIELDS set
 * (src/lib/tournament-cloneable-fields.ts, guarded by its own drift test);
 * these tests pin that the four pairing-relevant fields survive.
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
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/slug", () => ({
  deriveSlug: vi.fn((slug: string | null) => (slug ? `${slug}-copy` : null)),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(), create: vi.fn() },
    player: { create: vi.fn() },
    team: { create: vi.fn() },
    teamMember: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    categoryConfig: { createMany: vi.fn() },
    reportLayout: { createMany: vi.fn() },
    roundSchedule: { createMany: vi.fn() },
    forbiddenPair: { createMany: vi.fn() },
    prizeConfig: { createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { POST } from "../route";

const mockFindUnique = vi.mocked(db.tournament.findUnique);
const mockCreate = vi.mocked(db.tournament.create);
const mockTx = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const source = {
  id: "src-1",
  name: "Spring Open",
  type: "SWISS" as const,
  status: "IN_PROGRESS",
  rounds: 7,
  boardCount: 1,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  publicSlug: "spring-open",
  // Non-default config the copy is expected to preserve:
  pairingEngine: "JAVAFO",
  pairingAlgorithm: "BURSTEIN",
  unratedHandling: "BLANKET_DEFAULT",
  unratedDefaultRating: 1350,
  // Fields the copy route DOES list (sanity anchors):
  accelerationType: "STANDARD",
  clubProtection: true,
  clubProtectionUntilRound: 4,
  clubProtectionMinScore: 2.5,
  // Relations:
  players: [],
  teams: [],
  stages: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  reportLayouts: [],
  roundSchedules: [],
  forbiddenPairs: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockFindUnique.mockResolvedValue(source as never);
  mockCreate.mockResolvedValue({ id: "new-1", name: "Spring Open (Copy)" } as never);
  mockTx.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      tournament: { create: mockCreate },
      player: db.player,
      team: db.team,
      teamMember: db.teamMember,
      tiebreakConfig: db.tiebreakConfig,
      categoryConfig: db.categoryConfig,
      reportLayout: db.reportLayout,
      roundSchedule: db.roundSchedule,
      forbiddenPair: db.forbiddenPair,
      prizeConfig: db.prizeConfig,
    });
  });
});

const params = Promise.resolve({ id: "src-1" });

function callPost() {
  return POST(new Request("http://x", { method: "POST" }), { params }) as Promise<{
    body: unknown;
    status: number;
  }>;
}

function createdData() {
  return (mockCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
}

describe("RISK-030 — copy preserves pairing-relevant config", () => {
  it("pairingEngine / pairingAlgorithm survive the copy", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);
    const data = createdData();
    expect(data.pairingEngine).toBe("JAVAFO");
    expect(data.pairingAlgorithm).toBe("BURSTEIN");
  });

  it("unratedHandling / unratedDefaultRating survive the copy", async () => {
    await callPost();
    const data = createdData();
    expect(data.unratedHandling).toBe("BLANKET_DEFAULT");
    expect(data.unratedDefaultRating).toBe(1350);
    // Sanity anchors: neighbouring config that was always copied.
    expect(data.accelerationType).toBe("STANDARD");
    expect(data.clubProtection).toBe(true);
    expect(data.clubProtectionUntilRound).toBe(4);
  });
});
