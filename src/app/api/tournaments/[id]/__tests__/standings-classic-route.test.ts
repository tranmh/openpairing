// src/app/api/tournaments/[id]/__tests__/standings-classic-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Characterization of the classic (single-stage) dispatch of
 * `GET /api/tournaments/[id]/standings` for all seven tournament types
 * (docs/plans/maintainability-refactoring.md, Issue 3, step C0).
 *
 * `standings-stage-route.test.ts` pins the stage modes and the SWISS / SWISS_TEAM
 * classic path. This file adds the full type matrix: which calculator each type
 * reaches, with which arguments (arity included), with and without `?round=`,
 * and that the calculator's result is answered verbatim. The route has no
 * `scope` parameter; the stage scope is reached only through `?stageId=`.
 *
 * Pinned oddity: WAM / KNOCKOUT / KNOCKOUT_TEAM ignore `?round=` (their
 * calculators take only the id), while the team and individual calculators get
 * `(id, round)` — `(id, undefined)` when no round is given.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const calculateStandings = vi.fn();
const calculateTeamStandings = vi.fn();
const calculateWamStandings = vi.fn();
const calculateKoStandings = vi.fn();
const calculateTeamKoStandings = vi.fn();
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: (...a: unknown[]) => calculateStandings(...a),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: (...a: unknown[]) => calculateTeamStandings(...a),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: (...a: unknown[]) => calculateWamStandings(...a),
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: (...a: unknown[]) => calculateKoStandings(...a),
  calculateTeamKoStandings: (...a: unknown[]) => calculateTeamKoStandings(...a),
}));

const loadStageStandings = vi.fn();
const loadEntrantNames = vi.fn();
vi.mock("@/lib/stages/standings", () => ({
  loadStageStandings: (...a: unknown[]) => loadStageStandings(...a),
  loadEntrantNames: (...a: unknown[]) => loadEntrantNames(...a),
}));
const loadFinalRanking = vi.fn();
vi.mock("@/lib/stages/final-ranking", () => ({
  loadFinalRanking: (...a: unknown[]) => loadFinalRanking(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
    stageGroup: { count: async () => 0 },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/standings/route";

const params = Promise.resolve({ id: "t1" });
const req = (query = "") => ({ url: `https://x/api/tournaments/t1/standings${query}` }) as Request;

const CALCULATORS = {
  calculateStandings,
  calculateTeamStandings,
  calculateWamStandings,
  calculateKoStandings,
  calculateTeamKoStandings,
} as const;
type CalculatorName = keyof typeof CALCULATORS;

/** Each calculator answers a distinct marker payload so pass-through is provable. */
const PAYLOADS: Record<CalculatorName, unknown> = {
  calculateStandings: { rows: [{ playerId: "p1", rank: 1, score: 2 }], tiebreakColumns: [], ratingPreviewOrder: "DWZ_FIRST" },
  calculateTeamStandings: { rows: [{ teamId: "x", rank: 1, matchPoints: 4 }], tiebreakColumns: [] },
  calculateWamStandings: { groups: [{ name: "A", rows: [] }], marker: "wam" },
  calculateKoStandings: { rows: [{ playerId: "p1", rank: 1 }], marker: "ko" },
  calculateTeamKoStandings: { rows: [{ teamId: "x", rank: 1 }], marker: "ko-team" },
};

/** Expected dispatch per tournament type: calculator + whether it takes the round. */
const MATRIX: [type: string, calculator: CalculatorName, takesRound: boolean][] = [
  ["SWISS", "calculateStandings", true],
  ["ROUND_ROBIN", "calculateStandings", true],
  ["WAM", "calculateWamStandings", false],
  ["KNOCKOUT", "calculateKoStandings", false],
  ["SWISS_TEAM", "calculateTeamStandings", true],
  ["RR_TEAM", "calculateTeamStandings", true],
  ["KNOCKOUT_TEAM", "calculateTeamKoStandings", false],
];

function calledCalculators() {
  return Object.fromEntries(
    Object.entries(CALCULATORS)
      .filter(([, fn]) => fn.mock.calls.length > 0)
      .map(([name, fn]) => [name, fn.mock.calls]),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const [name, fn] of Object.entries(CALCULATORS)) {
    fn.mockResolvedValue(PAYLOADS[name as CalculatorName]);
  }
  stageFindMany.mockResolvedValue([
    { id: "s0", index: 0, name: "Hauptturnier", pairingSystem: "SWISS", status: "ACTIVE", isPlayoff: false },
  ]);
});

describe.each(MATRIX)("%s", (type, calculator, takesRound) => {
  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type });
    // The lone stage IS the tournament (its type's own system, no groups):
    // a mismatched or grouped one answers its stage (final review, finding 1).
    stageFindMany.mockResolvedValue([
      { id: "s0", index: 0, name: "Hauptturnier", pairingSystem: type, status: "ACTIVE", isPlayoff: false, config: {} },
    ]);
  });

  test("without ?round=", async () => {
    const res = (await GET(req(), { params })) as unknown as { status: number; body: unknown };
    expect(res.status).toBe(200);
    expect(res.body).toBe(PAYLOADS[calculator]);
    // Exactly one calculator, with the id — plus an explicit `undefined` round
    // for the two score calculators (arity 2).
    expect(calledCalculators()).toEqual({
      [calculator]: [takesRound ? ["t1", undefined] : ["t1"]],
    });
    expect(loadStageStandings).not.toHaveBeenCalled();
    expect(loadFinalRanking).not.toHaveBeenCalled();
  });

  test("with ?round=2", async () => {
    const res = (await GET(req("?round=2"), { params })) as unknown as { status: number; body: unknown };
    expect(res.status).toBe(200);
    expect(res.body).toBe(PAYLOADS[calculator]);
    // Decision D8: the WAM groups get the round as `{ upToRound }`.
    expect(calledCalculators()).toEqual({
      [calculator]: [type === "WAM" ? ["t1", { upToRound: 2 }] : takesRound ? ["t1", 2] : ["t1"]],
    });
  });

  test("zero stage rows dispatch the same way as one", async () => {
    stageFindMany.mockResolvedValue([]);
    await GET(req("?round=1"), { params });
    expect(calledCalculators()).toEqual({
      [calculator]: [type === "WAM" ? ["t1", { upToRound: 1 }] : takesRound ? ["t1", 1] : ["t1"]],
    });
  });

  test("an invalid ?round= is a 400 before any calculator runs", async () => {
    const res = (await GET(req("?round=0"), { params })) as unknown as { status: number; body: unknown };
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.invalidRoundParameter" });
    expect(calledCalculators()).toEqual({});
  });
});

test("the type query selects only id + type", async () => {
  tournamentFindUnique.mockResolvedValue({ id: "t1", type: "SWISS" });
  await GET(req(), { params });
  expect(tournamentFindUnique.mock.calls).toEqual([[{ where: { id: "t1" }, select: { id: true, type: true } }]]);
  expect(stageFindMany.mock.calls).toEqual([[{ where: { tournamentId: "t1" }, orderBy: { index: "asc" } }]]);
});
