// src/lib/export/__tests__/excel-reports.test.ts
// Shared data builders and registry lookup behind the Excel export route
// (docs/plans/maintainability-refactoring.md, Issue 3, step C1). The norm,
// player-card and crosstable data are the reports page's builders, tested in
// src/lib/reports/__tests__/report-data.test.ts and crosstable-rounds tests. The route's
// end-to-end output is pinned by
// src/app/api/tournaments/[id]/export/__tests__/excel-characterization.test.ts;
// these tests pin the pure pieces on small fixtures.
import { describe, it, expect, vi } from "vitest";

// The registry module imports the standings calculators and progress loaders
// (which reach the DB); the pure builders under test never call them.
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: vi.fn() }));
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings: vi.fn() }));
vi.mock("@/lib/reports/progress-data", () => ({
  loadProgressTable: vi.fn(),
  loadTeamProgressTable: vi.fn(),
}));
// Wrapped (not replaced) so the IT1 test can read the certificate input.
const buildTitleCertificatesSpy = vi.hoisted(() => vi.fn());
vi.mock("@/lib/fide/title-certificate", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fide/title-certificate")>();
  buildTitleCertificatesSpy.mockImplementation(actual.buildTitleCertificates);
  return { ...actual, buildTitleCertificates: buildTitleCertificatesSpy };
});
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));

import type { GameResult, RoundStatus, TournamentType } from "@/generated/prisma/client";
import {
  EXCEL_REPORTS,
  buildArbiterReportInfo,
  buildIt1Data,
  buildRatingReportData,
  createExcelReportContext,
  getExcelReport,
  type ExcelPlayer,
  type ExcelReportRoundInput,
  type ExcelTournament,
} from "../excel-reports";
import { REPORT_TYPES } from "@/lib/reports/format";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import { getPlayerRating } from "@/lib/pairing/converter";
import {
  TOURNAMENT_TYPES,
  isTeamTournament,
} from "@/lib/tournament-types";

// ─── Fixtures ───────────────────────────────────────────────────────────────

function player(id: string, overrides: Partial<ExcelPlayer> = {}): ExcelPlayer {
  return {
    id,
    name: `Player ${id}`,
    title: null,
    ratingNational: 1800,
    ratingInternational: 2000,
    dwzIndex: null,
    fideId: `fide-${id}`,
    nationalId: null,
    federation: "GER",
    club: null,
    klassenstufe: null,
    publicRemark: null,
    sex: "m",
    active: true,
    birthDate: null,
    startingRank: 1,
    kFactor: null,
    ratingInternationalAtStart: null,
    ...overrides,
  };
}

type Pairing = ExcelReportRoundInput["pairings"][number];

function game(white: string, black: string | null, result: GameResult): Pairing {
  return {
    whitePlayerId: white,
    blackPlayerId: black,
    whitePlayer: { id: white },
    blackPlayer: black ? { id: black } : null,
    result,
  };
}

function round(
  roundNumber: number,
  pairings: Pairing[],
  status: RoundStatus = "COMPLETED",
  teamPairings: ExcelReportRoundInput["teamPairings"] = [],
): ExcelReportRoundInput {
  return { roundNumber, status, pairings, teamPairings };
}

const INFO: ReportTournamentInfo = {
  name: "Test Open",
  type: "SWISS",
  dateFrom: null,
  dateTo: null,
  location: "Stuttgart",
};

const HEADER_FIELDS = {
  federation: "GER",
  timeControl: "90/40+30",
  timeControlType: "STANDARD",
  rounds: 3,
  chiefArbiter: "Chief",
  chiefArbiterFideId: "123",
  deputyChiefArbiter: "Deputy",
  arbiters: " A , B ,, C ",
} as const;

// ─── Context ────────────────────────────────────────────────────────────────

describe("createExcelReportContext", () => {
  function contextFor(type: TournamentType, extra: Partial<ExcelTournament> = {}) {
    const tournament = {
      name: "T",
      type,
      dateFrom: null,
      dateTo: null,
      location: null,
      sortingDisplay: "NAT_THEN_INT_RATING",
      chess960: false,
      chess960Mode: "ROUND",
      chess960Sp: null,
      players: [
        player("a", { ratingNational: 0, ratingInternational: 2100 }),
        player("b", { active: false }),
        player("c", { ratingNational: 1700 }),
      ],
      roundsList: [
        { roundNumber: 1, status: "COMPLETED" },
        { roundNumber: 2, status: "COMPLETED" },
        { roundNumber: 3, status: "IN_PROGRESS" },
      ],
      ...extra,
    } as unknown as ExcelTournament;
    return createExcelReportContext({ tournamentId: "t1", tournament });
  }

  it.each(TOURNAMENT_TYPES)("derives the flags for %s from the predicates", (type) => {
    const ctx = contextFor(type);
    expect(ctx.isTeam).toBe(isTeamTournament(type));
    expect(ctx.tournamentId).toBe("t1");
    expect(ctx.tournamentInfo).toEqual({
      name: "T",
      type,
      dateFrom: null,
      dateTo: null,
      location: null,
    });
  });

  it("lists the active players only, with the sortingDisplay rating", () => {
    const ctx = contextFor("SWISS");
    expect(ctx.playerRows.map((p) => p.id)).toEqual(["a", "c"]);
    expect(ctx.playerRows.map((p) => p.rating)).toEqual([
      getPlayerRating(0, 2100, "NAT_THEN_INT_RATING"),
      getPlayerRating(1700, 2000, "NAT_THEN_INT_RATING"),
    ]);
  });

  it("resolves chess960 info per mode", () => {
    expect(contextFor("SWISS").chess960For({ chess960Sp: 5 })).toBeNull();
    const roundMode = contextFor("SWISS", { chess960: true, chess960Mode: "ROUND" });
    expect(roundMode.chess960For({ chess960Sp: 5 })).toEqual({ sp: 5, gameMode: false });
    expect(roundMode.chess960For(undefined)).toEqual({ sp: null, gameMode: false });
    const gameMode = contextFor("SWISS", { chess960: true, chess960Mode: "GAME" });
    expect(gameMode.chess960For({ chess960Sp: 5 })).toEqual({ sp: null, gameMode: true });
  });

  it("translates the progress labels on demand", async () => {
    const labels = await contextFor("SWISS").progressLabels();
    expect(labels.title).toBe("reports.progressTable");
    expect(labels.white).toBe("reports.progressColorWhite");
  });
});

// ─── Report headers ─────────────────────────────────────────────────────────

describe("buildArbiterReportInfo", () => {
  it("adds the arbiter fields and splits the arbiter list", () => {
    expect(buildArbiterReportInfo(HEADER_FIELDS, INFO)).toEqual({
      ...INFO,
      federation: "GER",
      timeControl: "90/40+30",
      timeControlType: "STANDARD",
      rounds: 3,
      chiefArbiter: "Chief",
      chiefArbiterFideId: "123",
      deputyChiefArbiter: "Deputy",
      arbiters: ["A", "B", "C"],
    });
  });

  it("answers an empty list without arbiters", () => {
    expect(buildArbiterReportInfo({ ...HEADER_FIELDS, arbiters: null }, INFO).arbiters).toEqual([]);
  });
});

describe("buildIt1Data", () => {
  it("feeds the whole roster and the completed rounds to the certificates", () => {
    buildTitleCertificatesSpy.mockClear();
    const players = [player("a"), player("b", { active: false })];
    const { certificates, it1Info } = buildIt1Data(
      {
        ...HEADER_FIELDS,
        players,
        roundsList: [
          round(1, [game("a", "b", "WHITE_WIN")]),
          round(2, [game("b", "a", "DRAW")], "IN_PROGRESS"),
        ],
      },
      INFO,
    );
    expect(it1Info).toEqual({
      ...INFO,
      federation: "GER",
      timeControl: "90/40+30",
      timeControlType: "STANDARD",
      rounds: 3,
      chiefArbiter: "Chief",
      chiefArbiterFideId: "123",
    });
    expect(buildTitleCertificatesSpy).toHaveBeenCalledTimes(1);
    const [certPlayers, certRounds] = buildTitleCertificatesSpy.mock.calls[0];
    expect(certPlayers.map((p: { id: string; active: boolean }) => [p.id, p.active])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(certRounds).toEqual([
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }],
      },
    ]);
    // One game is far from any norm: no certificate.
    expect(certificates).toEqual([]);
  });
});

// ─── Rating report ──────────────────────────────────────────────────────────

describe("buildRatingReportData", () => {
  const players = [player("a"), player("b", { ratingInternational: 2100 })];
  // Individual pairings say a beat b; the board game says b beat a, so the
  // feed that was used is visible in the result.
  const roundsList = [
    round(1, [game("a", "b", "WHITE_WIN")], "COMPLETED", [
      {
        homeTeam: { id: "h" },
        awayTeam: { id: "w" },
        homeScore: 0,
        awayScore: 1,
        boardPairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "BLACK_WIN" }],
      },
    ]),
    round(2, [game("b", "a", "WHITE_WIN")], "IN_PROGRESS"),
  ];

  it.each(TOURNAMENT_TYPES)("feeds %s from the right game list", (type) => {
    const report = buildRatingReportData({
      type,
      name: "T",
      federation: "GER",
      location: null,
      dateFrom: null,
      dateTo: null,
      timeControl: null,
      timeControlType: "STANDARD",
      players,
      roundsList,
    });
    const a = report.players.find((p) => p.playerId === "a")!;
    expect(a.games).toHaveLength(1);
    expect(a.games[0].roundNumber).toBe(1);
    expect(a.w).toBe(isTeamTournament(type) ? 0 : 1);
  });
});

// ─── Registry ───────────────────────────────────────────────────────────────

describe("EXCEL_REPORTS / getExcelReport", () => {
  const WITHOUT_BUILDER = ["name-cards", "game-protocols", "match-protocols", "prize-list", "official-dwz", "upsets"];

  it("has a builder for every report type except the six print-only ones", () => {
    expect(
      Object.entries(EXCEL_REPORTS)
        .filter(([, entry]) => entry !== null)
        .map(([key]) => key)
        .sort(),
    ).toEqual(
      REPORT_TYPES.map((r) => r.key)
        .filter((k) => !WITHOUT_BUILDER.includes(k))
        .sort(),
    );
  });

  it("shares one builder between standings and standings-2col", () => {
    expect(EXCEL_REPORTS.standings?.build).toBe(EXCEL_REPORTS["standings-2col"]?.build);
  });

  it("looks up own keys only", () => {
    expect(getExcelReport("pairings")).toBe(EXCEL_REPORTS.pairings);
    for (const key of [...WITHOUT_BUILDER, "constructor", "toString", "__proto__", "", null, undefined]) {
      expect(getExcelReport(key)).toBeUndefined();
    }
  });
});

describe("EXCEL_REPORTS is self-describing", () => {
  // Read through a loose view so this file states the contract without
  // depending on the entry type's spelling.
  const registry: Record<string, unknown> = EXCEL_REPORTS;
  const flagged = (flag: string) =>
    Object.entries(registry)
      .filter(([, entry]) => entry != null && (entry as Record<string, unknown>)[flag] === true)
      .map(([key]) => key)
      .sort();

  it("has an own entry for every report type: a builder or an explicit null", () => {
    for (const { key } of REPORT_TYPES) {
      expect(Object.hasOwn(registry, key), key).toBe(true);
      const entry = registry[key];
      if (entry === null) continue;
      expect(typeof (entry as { build?: unknown }).build, key).toBe("function");
    }
    expect(
      REPORT_TYPES.map((r) => r.key).filter((key) => registry[key] === null).sort(),
    ).toEqual(["game-protocols", "match-protocols", "name-cards", "official-dwz", "prize-list", "upsets"]);
  });

  it("flags the whole-tournament tables (stage workbook on pipelines, KO gate, bulk skip)", () => {
    // The route's former STAGE_AWARE_REPORTS list.
    expect(flagged("wholeTournamentTable")).toEqual([
      "crosstable",
      "progress",
      "standings",
      "standings-2col",
    ]);
  });

  it("carries no flag besides wholeTournamentTable (REPORT_TYPES[].roundSpecific gates bulk rounds)", () => {
    for (const [key, entry] of Object.entries(registry)) {
      if (entry === null) continue;
      expect(Object.keys(entry as object).sort(), key).toEqual(
        flagged("wholeTournamentTable").includes(key) ? ["build", "wholeTournamentTable"] : ["build"],
      );
    }
  });
});
