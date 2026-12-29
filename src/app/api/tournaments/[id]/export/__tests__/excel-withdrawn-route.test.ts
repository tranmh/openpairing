// src/app/api/tournaments/[id]/export/__tests__/excel-withdrawn-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/excel` — a player deactivated mid-event
 * still played rated games. The FIDE rating report (ΔR) and the IT1 title
 * certificates must count those games, for the withdrawn player and for every
 * opponent they met; the route previously fed only the active roster.
 */

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));

const fakeWorkbook = { xlsx: { writeBuffer: async () => Buffer.from("XLSX") } };
const buildFideRatingReportWorkbook = vi.fn(async (..._a: unknown[]) => fakeWorkbook);
const buildIT1Workbook = vi.fn(async (..._a: unknown[]) => fakeWorkbook);
vi.mock("@/lib/export/excel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/excel")>();
  return {
    ...actual,
    buildFideRatingReportWorkbook: (...a: unknown[]) => buildFideRatingReportWorkbook(...a),
    buildIT1Workbook: (...a: unknown[]) => buildIT1Workbook(...a),
  };
});

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/excel/route";
import type { FideRatingReport } from "@/lib/export/fide-rating-report";
import type { TitleCertificate } from "@/lib/fide/title-certificate";

const params = Promise.resolve({ id: "t1" });
const req = (query: string) =>
  new Request(`https://x/api/tournaments/t1/export/excel${query}`);

const FEDS = ["GER", "USA", "FRA", "ESP", "ITA", "NOR", "POL"];

function player(id: string, rank: number, over: Record<string, unknown> = {}) {
  return {
    id,
    name: `Player ${id}`,
    title: null,
    ratingNational: 2000,
    ratingInternational: 2000,
    dwzIndex: null,
    fideId: `100${rank}`,
    nationalId: null,
    federation: "GER",
    club: null,
    klassenstufe: null,
    sex: "M",
    active: true,
    birthDate: null,
    startingRank: rank,
    kFactor: null,
    ratingInternationalAtStart: null,
    ...over,
  };
}

function round(roundNumber: number, white: string, black: string, result: string) {
  return {
    roundNumber,
    stageId: "s0",
    status: "COMPLETED",
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    chess960Sp: null,
    pairings: [
      {
        whitePlayerId: white,
        blackPlayerId: black,
        result,
        whitePlayer: { id: white, name: `Player ${white}`, startingRank: 0 },
        blackPlayer: { id: black, name: `Player ${black}`, startingRank: 0 },
      },
    ],
    teamPairings: [],
  };
}

// Hero (2300) meets seven 2400-rated IMs and scores 5/7 — an IM norm. The
// round-7 opponent withdrew (deactivated) right after that game.
const opponents = FEDS.map((fed, i) =>
  player(`opp${i + 1}`, i + 2, {
    title: "IM",
    ratingInternational: 2400,
    federation: fed,
    active: i !== 6,
  }),
);
const TOURNAMENT = {
  id: "t1",
  name: "Norm Open",
  type: "SWISS",
  // The norm list and the rating report need a FIDE-rated tournament.
  ratedFide: true,
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-07"),
  location: "Stuttgart",
  rounds: 7,
  sortingDisplay: "ELO",
  isSchoolTournament: false,
  chess960: false,
  chess960Mode: null,
  chess960Sp: null,
  koTotalRounds: null,
  federation: "GER",
  timeControl: "90/40+30",
  timeControlType: "STANDARD",
  chiefArbiter: null,
  chiefArbiterFideId: null,
  deputyChiefArbiter: null,
  arbiters: null,
  players: [
    player("hero", 1, { ratingInternational: 2300 }),
    ...opponents,
    player("ghost", 9, { active: false }), // withdrew before round 1
  ],
  teams: [],
  roundsList: FEDS.map((_, i) =>
    round(i + 1, "hero", `opp${i + 1}`, i < 5 ? "WHITE_WIN" : "BLACK_WIN"),
  ),
};

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue(TOURNAMENT);
  stageFindMany.mockResolvedValue([]);
});

describe("FIDE rating report", () => {
  test("the withdrawn opponent keeps a ΔR row and the hero keeps all seven games", async () => {
    const res = await GET(req("?type=rating-report"), { params });
    expect(res.status).toBe(200);
    const report = buildFideRatingReportWorkbook.mock.calls[0]![1] as FideRatingReport;
    const ids = report.players.map((p) => p.playerId);
    expect(ids).toContain("opp7");
    expect(ids).not.toContain("ghost");
    const hero = report.players.find((p) => p.playerId === "hero")!;
    expect(hero.games).toHaveLength(7);
    const withdrawn = report.players.find((p) => p.playerId === "opp7")!;
    expect(withdrawn.games).toHaveLength(1);
  });
});

describe("IT1 title certificates", () => {
  test("the game against the withdrawn opponent counts toward the norm", async () => {
    const res = await GET(req("?type=it1"), { params });
    expect(res.status).toBe(200);
    const certificates = buildIT1Workbook.mock.calls[0]![1] as TitleCertificate[];
    expect(certificates).toHaveLength(1);
    expect(certificates[0]!.playerId).toBe("hero");
    expect(certificates[0]!.gameCount).toBe(7);
    expect(certificates[0]!.achievedNorms.map((n) => n.normType)).toContain("IM");
  });
});
