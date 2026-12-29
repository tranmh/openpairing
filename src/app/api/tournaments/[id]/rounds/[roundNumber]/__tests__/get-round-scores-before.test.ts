/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/tournaments/[id]/rounds/[n] carries the points each player (or team)
 * takes INTO round n, so the arbiter's pairing list and manual-pairing editor
 * can show them next to the rating ("aktuelle Punkte in der Paarungsliste").
 * Brackets carry nothing; a failing standings computation must never break the
 * round payload itself.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findUnique: vi.fn() },
    stage: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(),
}));

import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { GET } from "../route";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockRound = vi.mocked(db.round.findUnique);
const mockStage = vi.mocked(db.stage.findUnique);
const mockRead = vi.mocked(requireTournamentReadAccess);
const mockCalc = vi.mocked(calculateStandings);
const mockTeamCalc = vi.mocked(calculateTeamStandings);

function call(roundNumber: string) {
  return GET({} as Request, {
    params: Promise.resolve({ id: "t1", roundNumber }),
  }) as unknown as Promise<{ status: number; body: Record<string, unknown> }>;
}

const ROUND = {
  id: "r3",
  roundNumber: 3,
  status: "PAIRED",
  stageId: null,
  pairings: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRead.mockResolvedValue({ session: { user: { id: "u1" } } } as never);
  mockRound.mockResolvedValue(ROUND as never);
  mockCalc.mockResolvedValue({
    rows: [
      { playerId: "p1", score: 2 },
      { playerId: "p2", score: 1.5 },
    ],
    tiebreakColumns: [],
  } as never);
  mockTeamCalc.mockResolvedValue({
    rows: [{ teamId: "tA", matchPoints: 4, gamePoints: 7 }],
    tiebreakColumns: [],
  } as never);
});

describe("GET round — scoresBefore", () => {
  test("Swiss: players' standings score after round n-1", async () => {
    mockTournament.mockResolvedValue({ type: "SWISS" } as never);
    const res = await call("3");
    expect(res.status).toBe(200);
    expect(mockCalc).toHaveBeenCalledWith("t1", 2);
    expect(res.body.id).toBe("r3");
    expect(res.body.scoresBefore).toEqual({ p1: 2, p2: 1.5 });
    expect(res.body.teamScoresBefore).toBeUndefined();
  });

  test("Round-Robin and WAM go through the same list view and get points too", async () => {
    for (const type of ["ROUND_ROBIN", "WAM"]) {
      mockTournament.mockResolvedValue({ type } as never);
      const res = await call("3");
      expect(res.body.scoresBefore).toEqual({ p1: 2, p2: 1.5 });
    }
  });

  test("team tournament: team match points, keyed by team id", async () => {
    mockTournament.mockResolvedValue({ type: "SWISS_TEAM" } as never);
    const res = await call("3");
    // The points the teams are paired on: no deductions (Phase 2b review, finding 13).
    expect(mockTeamCalc).toHaveBeenCalledWith("t1", 2, undefined, { penalties: false });
    expect(res.body.teamScoresBefore).toEqual({ tA: 4 });
    expect(res.body.scoresBefore).toBeUndefined();
  });

  test("KO tournaments carry no points (individual + team)", async () => {
    for (const type of ["KNOCKOUT", "KNOCKOUT_TEAM"]) {
      mockTournament.mockResolvedValue({ type } as never);
      const res = await call("3");
      expect(res.status).toBe(200);
      expect(res.body.scoresBefore).toBeUndefined();
      expect(res.body.teamScoresBefore).toBeUndefined();
    }
    expect(mockCalc).not.toHaveBeenCalled();
    expect(mockTeamCalc).not.toHaveBeenCalled();
  });

  test("multi-stage: the round's STAGE system decides, not tournament.type", async () => {
    // SWISS → KNOCKOUT pipeline: tournament.type stays SWISS, the bracket
    // stage's rounds get no points.
    mockTournament.mockResolvedValue({ type: "SWISS" } as never);
    mockRound.mockResolvedValue({ ...ROUND, stageId: "s2" } as never);
    mockStage.mockResolvedValue({ pairingSystem: "KNOCKOUT" } as never);
    const res = await call("3");
    expect(res.body.scoresBefore).toBeUndefined();
    expect(mockCalc).not.toHaveBeenCalled();
  });

  test("a failing standings computation never breaks the round payload", async () => {
    mockTournament.mockResolvedValue({ type: "SWISS" } as never);
    mockCalc.mockRejectedValue(new Error("boom"));
    const res = await call("3");
    expect(res.status).toBe(200);
    expect(res.body.id).toBe("r3");
    expect(res.body.scoresBefore).toBeUndefined();
  });
});
