/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * IDOR coverage for tournament sub-route GET handlers.
 *
 * Each route currently used `requireAuth()` only, letting any authenticated
 * user read another tournament's full data (players, results, prizes, etc.) —
 * including PII like email, birthDate, fideId, nationalId. After the fix,
 * each GET handler must call `requireTournamentAccess(id)` which checks
 * ownership/collaboration and returns 403 otherwise.
 *
 * Strategy: mock `@/lib/auth` (auth()) and `@/lib/db`, then let the real
 * `requireAuth` / `requireTournamentAccess` from auth-helpers run. The
 * tournament is owned by "owner-id"; the caller is "other-user" (PLAYER)
 * with no collaborator row → expect 403.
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

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    prizeConfig: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    reportLayout: { findMany: vi.fn(), findFirst: vi.fn() },
    categoryConfig: { findMany: vi.fn() },
    round: { findUnique: vi.fn() },
    excludedRound: { findMany: vi.fn() },
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

// Tiebreak/KO/WAM calculators are pulled in by standings/route.ts. Stub them
// so the route can resolve imports even though the test never reaches them
// (the auth gate must fire first).
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: vi.fn().mockResolvedValue([]),
  calculateTeamKoStandings: vi.fn().mockResolvedValue([]),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockCollaboratorFindUnique = vi.mocked(db.tournamentCollaborator.findUnique);

beforeEach(() => {
  vi.clearAllMocks();

  // Caller is an authenticated PLAYER not associated with the tournament.
  mockAuth.mockResolvedValue({
    user: { id: "other-user", role: "PLAYER", email: "p@x", name: "P" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id: "other-user",
    role: "PLAYER",
    email: "p@x",
    name: "P",
  } as never);

  // Tournament exists but is owned by someone else.
  mockTournamentFindUnique.mockResolvedValue({
    id: "t1",
    createdById: "owner-id",
    type: "SWISS",
    rounds: 7,
    koGamesPerMatch: 1,
  } as never);

  // No collaborator row for this caller.
  mockCollaboratorFindUnique.mockResolvedValue(null as never);

  // Domain queries return empty/null so the routes can complete their happy
  // path if (incorrectly) reached — the assertion catches the 200, not a 500.
  vi.mocked(db.player.findMany).mockResolvedValue([] as never);
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
  vi.mocked(db.prizeConfig.findMany).mockResolvedValue([] as never);
  vi.mocked(db.roundSchedule.findMany).mockResolvedValue([] as never);
  vi.mocked(db.tiebreakConfig.findMany).mockResolvedValue([] as never);
  vi.mocked(db.reportLayout.findMany).mockResolvedValue([] as never);
  vi.mocked(db.reportLayout.findFirst).mockResolvedValue({
    id: "l1",
    tournamentId: "t1",
    reportType: "STANDINGS",
    name: "default",
    isDefault: true,
  } as never);
  vi.mocked(db.categoryConfig.findMany).mockResolvedValue([] as never);
  vi.mocked(db.round.findUnique).mockResolvedValue({
    id: "r1",
    tournamentId: "t1",
    roundNumber: 1,
    status: "PAIRED",
    pairings: [],
    koTiebreakStage: null,
  } as never);
  vi.mocked(db.excludedRound.findMany).mockResolvedValue([] as never);
});

function makeRequest(url = "http://localhost/api/x"): Request {
  return { url } as Request;
}

const idParams = Promise.resolve({ id: "t1" });
const idAndRoundParams = Promise.resolve({ id: "t1", roundNumber: "1" });
const idAndLayoutParams = Promise.resolve({ id: "t1", layoutId: "l1" });

type RouteResponse = { status: number; body?: unknown } | Response;

function statusOf(res: RouteResponse): number {
  return (res as { status: number }).status;
}

describe("IDOR — tournament sub-route GETs require tournament access", () => {
  test("GET /players → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../players/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /prizes → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../prizes/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /schedule → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../schedule/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /tiebreaks → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../tiebreaks/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /report-layouts → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../report-layouts/route");
    const res = (await GET(
      makeRequest("http://localhost/api/x?reportType=STANDINGS"),
      { params: idParams } as never,
    )) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /report-layouts/[layoutId] → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../report-layouts/[layoutId]/route");
    const res = (await GET(makeRequest(), { params: idAndLayoutParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /teams → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../teams/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /standings → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../standings/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /categories → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../categories/route");
    const res = (await GET(makeRequest(), { params: idParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /rounds/[roundNumber] → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../rounds/[roundNumber]/route");
    const res = (await GET(makeRequest(), { params: idAndRoundParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });

  test("GET /rounds/[roundNumber]/exclusions → 403 when caller has no tournament access", async () => {
    const { GET } = await import("../rounds/[roundNumber]/exclusions/route");
    const res = (await GET(makeRequest(), { params: idAndRoundParams } as never)) as RouteResponse;
    expect(statusOf(res)).toBe(403);
  });
});
