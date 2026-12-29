// src/app/api/tournaments/[id]/export/__tests__/rating-report-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/rating-report` (RTG —
 * docs/plans/fide-endorsement.md, Workstream C).
 *
 * Contract:
 *  1. read-tier guard (`requireTournamentReadAccess`), .xlsx download response
 *     — same conventions as export/trf;
 *  2. individual types feed their pairings, team types their board-level
 *     games (FIDE rates game-by-game) — no tournament-type exclusions;
 *  3. Ro prefers the start-of-tournament rating snapshot;
 *  4. only COMPLETED rounds are queried (the where clause) — report math
 *     itself is pinned in src/lib/export/__tests__/fide-rating-report.test.ts.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));

const requireTournamentReadAccess = vi.fn<
  (id: string) => Promise<{ tournament?: { id: string }; error?: Response }>
>(async () => ({ tournament: { id: "t1" } }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: (id: string) => requireTournamentReadAccess(id),
}));

const fakeWorkbook = {
  xlsx: { writeBuffer: async () => Buffer.from("XLSX") },
};
const buildFideRatingReportWorkbook = vi.fn<
  (info: unknown, report: unknown) => Promise<typeof fakeWorkbook>
>(async () => fakeWorkbook);
vi.mock("@/lib/export/excel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/excel")>();
  return {
    ...actual,
    buildFideRatingReportWorkbook: ((info: unknown, report: unknown) =>
      buildFideRatingReportWorkbook(
        info,
        report,
      )) as unknown as typeof actual.buildFideRatingReportWorkbook,
  };
});

const tournamentFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/rating-report/route";
import type { FideRatingReport } from "@/lib/export/fide-rating-report";

const params = Promise.resolve({ id: "t1" });
const req = () =>
  new Request("https://x/api/tournaments/t1/export/rating-report");

function player(id: string, rating: number, atStart: number | null = null) {
  return {
    id,
    name: `Player ${id}`,
    fideId: `100-${id}`,
    federation: "GER",
    ratingInternational: rating,
    ratingInternationalAtStart: atStart,
    kFactor: null,
  };
}

const BASE = {
  id: "t1",
  name: "Rating Open",
  type: "SWISS",
  location: "Stuttgart",
  federation: "GER",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  timeControl: "90/40+30",
  timeControlType: "STANDARD",
  players: [player("p1", 2000), player("p2", 2084)],
  roundsList: [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
      ],
      teamPairings: [],
    },
  ],
};

/** The report the route handed to the workbook builder. */
function builtReport(): FideRatingReport {
  const [, report] = buildFideRatingReportWorkbook.mock.calls[0];
  return report as FideRatingReport;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireTournamentReadAccess.mockResolvedValue({ tournament: { id: "t1" } });
  tournamentFindUnique.mockResolvedValue(BASE);
  buildFideRatingReportWorkbook.mockResolvedValue(fakeWorkbook);
});

describe("response conventions", () => {
  test("answers an .xlsx attachment with the slugged filename", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="rating-open-rating-report.xlsx"',
    );
    expect(await res.text()).toBe("XLSX");
  });

  test("the read guard's error response is returned untouched", async () => {
    const denied = new Response("nope", { status: 403 });
    requireTournamentReadAccess.mockResolvedValue({ error: denied });
    const res = await GET(req(), { params });
    expect(res).toBe(denied);
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });

  test("404 when the tournament does not exist", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await GET(req(), { params });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("apiError.tournamentNotFound");
  });

  test("500 with the i18n message when the export blows up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    buildFideRatingReportWorkbook.mockRejectedValue(new Error("boom"));
    const res = await GET(req(), { params });
    expect(res.status).toBe(500);
    // JSON through errorResponse (route helpers), no longer a plain-text body.
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
  });

  test("only COMPLETED rounds are queried", async () => {
    await GET(req(), { params });
    const query = tournamentFindUnique.mock.calls[0][0] as {
      select: { roundsList: { where: { status: string } } };
    };
    expect(query.select.roundsList.where).toEqual({ status: "COMPLETED" });
  });
});

describe("withdrawn players", () => {
  test("the query loads withdrawn players too, with their active flag", async () => {
    await GET(req(), { params });
    const query = tournamentFindUnique.mock.calls[0][0] as {
      select: { players: { where?: unknown; select: Record<string, unknown> } };
    };
    expect(query.select.players.where).toBeUndefined();
    expect(query.select.players.select.active).toBe(true);
  });

  test("a player withdrawn after playing keeps a ΔR row, and their opponent keeps the game", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      players: [
        { ...player("p1", 2000), active: true },
        { ...player("p2", 2084), active: true },
        { ...player("w", 2200), active: false },
        { ...player("ghost", 2300), active: false },
      ],
      roundsList: [
        ...BASE.roundsList,
        {
          roundNumber: 2,
          pairings: [
            { whitePlayerId: "w", blackPlayerId: "p1", result: "WHITE_WIN" },
          ],
          teamPairings: [],
        },
      ],
    });
    await GET(req(), { params });
    const report = builtReport();
    expect(report.players.map((p) => p.playerId)).toEqual(["p1", "p2", "w"]);
    expect(report.players[0].games.map((g) => g.roundNumber)).toEqual([1, 2]);
    const withdrawn = report.players[2];
    expect(withdrawn.games).toHaveLength(1);
    expect(withdrawn.delta).not.toBe(0);
  });
});

describe("report feed", () => {
  test("individual types feed their pairings; header carries federation + time control", async () => {
    await GET(req(), { params });
    const report = builtReport();
    expect(report.tournament).toMatchObject({
      name: "Rating Open",
      federation: "GER",
      timeControl: "90/40+30",
      timeControlType: "STANDARD",
    });
    expect(report.players.map((p) => p.playerId)).toEqual(["p1", "p2"]);
    expect(report.players[0].games).toHaveLength(1);
    expect(report.players[0].games[0]).toMatchObject({
      roundNumber: 1,
      rc: 2084,
      w: 1,
    });
  });

  test("Ro prefers the start-of-tournament snapshot over the live rating", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      players: [player("p1", 2010, 2000), player("p2", 2084)],
    });
    await GET(req(), { params });
    expect(builtReport().players[0].ratingOld).toBe(2000);
  });

  test("team types feed board-level games, one per board under the round's number", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...BASE,
      type: "SWISS_TEAM",
      players: [
        player("h1", 2100),
        player("h2", 1900),
        player("g1", 2000),
        player("g2", 2000),
      ],
      roundsList: [
        {
          roundNumber: 1,
          pairings: [],
          teamPairings: [
            {
              boardPairings: [
                { whitePlayerId: "h1", blackPlayerId: "g1", result: "WHITE_WIN" },
                { whitePlayerId: "g2", blackPlayerId: "h2", result: "DRAW" },
              ],
            },
          ],
        },
      ],
    });
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    const report = builtReport();
    const h1 = report.players.find((p) => p.playerId === "h1")!;
    const h2 = report.players.find((p) => p.playerId === "h2")!;
    expect(h1.games).toHaveLength(1);
    expect(h1.games[0]).toMatchObject({ roundNumber: 1, rc: 2000, w: 1 });
    expect(h2.games[0]).toMatchObject({ roundNumber: 1, color: "black", w: 0.5 });
  });
});
