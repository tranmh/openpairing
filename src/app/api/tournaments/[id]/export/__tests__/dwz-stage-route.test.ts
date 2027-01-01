// src/app/api/tournaments/[id]/export/__tests__/dwz-stage-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/dwz` across a multi-stage pipeline
 * (docs/plans/multi-stage-pipeline.md §Exports, Phase 11).
 *
 * The DSB rates games, so the file is ONE continuous list in real play order
 * across every stage. What this pins is the route's half of that contract:
 *  - rounds are queried ascending by GLOBAL round number (continuous across
 *    stages) and games are collected in that order;
 *  - each round contributes through BOTH `pairings` (individual) and
 *    `teamPairings.boardPairings` (team boards) instead of branching on
 *    `tournament.type`, which is pinned to stage 0's system and cannot describe a
 *    later stage. The two tables are disjoint per round, so nothing doubles up;
 *  - playoff/Stichkampf rounds are included; KO tiebreak sub-rounds stay excluded
 *    by the query filter.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const buildDwzExport = vi.fn((..._args: unknown[]) => "<xml/>");
vi.mock("@/lib/export/dwz-export", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/dwz-export")>();
  return { ...actual, buildDwzExport: (...a: unknown[]) => buildDwzExport(...a) };
});

const tournamentFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/dwz/route";
import type { DwzGame } from "@/lib/export/dwz-export";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const params = Promise.resolve({ id: "t1" });
const request = new Request("https://x/api/tournaments/t1/export/dwz");

function player(rank: number) {
  return {
    id: `p${rank}`,
    name: `Player ${rank}`,
    startingRank: rank,
    ratingInternational: 2000,
    fideId: null,
    nationalId: null,
    pkz: null,
    club: null,
    birthDate: new Date(Date.UTC(1990, 0, 1)),
    sex: "M",
    active: true,
  };
}

function individualRound(roundNumber: number, pairs: [string, string | null][]) {
  return {
    roundNumber,
    pairings: pairs.map(([white, black]) => ({
      whitePlayerId: white,
      blackPlayerId: black,
      result: "WHITE_WIN",
    })),
    teamPairings: [],
  };
}

function teamRound(roundNumber: number, boards: [string, string][]) {
  return {
    roundNumber,
    pairings: [],
    teamPairings: [
      {
        boardPairings: boards.map(([white, black]) => ({
          whitePlayerId: white,
          blackPlayerId: black,
          result: "DRAW",
        })),
      },
    ],
  };
}

const BASE = {
  id: "t1",
  name: "Pipeline Open",
  type: "SWISS",
  location: "Stuttgart",
  chiefArbiter: "Leitung",
  organizer: null,
  website: null,
  remarks: null,
  ageGroups: null,
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  timeControl: "90/40+30",
  rounds: 4,
  players: [player(1), player(2), player(3), player(4)],
  roundsList: [] as unknown[],
};

function gamesPassed(): DwzGame[] {
  return (buildDwzExport.mock.calls[0] as unknown as unknown[])[2] as DwzGame[];
}

beforeEach(() => {
  vi.clearAllMocks();
  buildDwzExport.mockReturnValue("<xml/>");
});

describe("continuous game list across stages", () => {
  test("Swiss → Stichkampf → KO: every game once, in global round order", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      roundsList: [
        individualRound(1, [
          ["p1", "p3"],
          ["p2", "p4"],
        ]),
        individualRound(2, [
          ["p1", "p2"],
          ["p3", "p4"],
        ]),
        // Stichkampf mini-stage (a real rated game, koTiebreakStage null)
        individualRound(3, [["p2", "p3"]]),
        // Bracket: semi-final with a bye, then the final
        individualRound(4, [
          ["p1", "p2"],
          ["p3", null],
        ]),
        individualRound(5, [["p1", "p3"]]),
      ],
    });

    const res = await GET(request, { params });
    expect(res.status).toBe(200);
    const games = gamesPassed();
    expect(games).toHaveLength(8);
    expect(games.map((g) => g.round)).toEqual([1, 1, 2, 2, 3, 4, 4, 5]);
    expect(games.map((g) => [g.whiteStartingRank, g.blackStartingRank])).toEqual([
      [1, 3],
      [2, 4],
      [1, 2],
      [3, 4],
      [2, 3],
      [1, 2],
      [3, null],
      [1, 3],
    ]);
  });

  test("rounds are queried ascending by global round number", async () => {
    tournamentFindUnique.mockResolvedValue({ ...BASE, roundsList: [] });
    await GET(request, { params });
    const select = tournamentFindUnique.mock.calls[0]![0].select;
    expect(select.roundsList.orderBy).toEqual({ roundNumber: "asc" });
    // KO tiebreak sub-rounds (rapid/blitz/Armageddon) stay out of a DWZ file.
    expect(select.roundsList.where).toEqual({
      status: "COMPLETED",
      koTiebreakStage: null,
    });
    // Deterministic order inside a round, so two exports diff cleanly.
    expect(select.roundsList.select.pairings.orderBy).toEqual([
      { boardNumber: "asc" },
      { koMatchNumber: "asc" },
    ]);
    expect(
      select.roundsList.select.teamPairings.select.boardPairings.orderBy,
    ).toEqual({ boardNumber: "asc" });
  });
});

describe("team boards flow as they always did", () => {
  test("a team round contributes its board games, exactly once", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      type: "SWISS_TEAM",
      roundsList: [
        teamRound(1, [
          ["p1", "p3"],
          ["p2", "p4"],
        ]),
        teamRound(2, [["p1", "p4"]]),
      ],
    });
    await GET(request, { params });
    const games = gamesPassed();
    expect(games).toHaveLength(3);
    expect(games.map((g) => [g.round, g.whiteStartingRank, g.blackStartingRank])).toEqual([
      [1, 1, 3],
      [1, 2, 4],
      [2, 1, 4],
    ]);
  });

  test("a mixed pipeline reads BOTH collections without depending on tournament.type", async () => {
    // An individual qualifier followed by a team-board round: with the old
    // `isTeamTournament(tournament.type)` branch one of the two would vanish.
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      roundsList: [
        individualRound(1, [["p1", "p2"]]),
        teamRound(2, [["p3", "p4"]]),
      ],
    });
    await GET(request, { params });
    expect(gamesPassed().map((g) => [g.round, g.whiteStartingRank])).toEqual([
      [1, 1],
      [2, 3],
    ]);
  });
});

describe("errors", () => {
  test("404 when the tournament does not exist", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await GET(request, { params });
    expect(res.status).toBe(404);
  });

  test("a validation failure is reported as a 400 with the issue list", async () => {
    const { DwzExportValidationError } = await import("@/lib/export/dwz-export");
    tournamentFindUnique.mockResolvedValue({ ...BASE, roundsList: [] });
    buildDwzExport.mockImplementation(() => {
      throw new DwzExportValidationError([{ code: "NO_GAMES" }]);
    });
    const res = await GET(request, { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("apiError.dwzExportIssueNoGames");
  });
});

describe("error contract (route helpers)", () => {
  test("an unexpected failure → 500 JSON internalServerError through errorResponse (admin alert)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const res = await GET(request, { params });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/export/dwz", status: 500 },
    });
  });
});
