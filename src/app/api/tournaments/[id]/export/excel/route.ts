// src/app/api/tournaments/[id]/export/excel/route.ts
import ExcelJS from "exceljs";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import { slugify } from "@/lib/slug";
import { SafeSheetWorkbook } from "@/lib/export/sheet-names";
import {
  maxExcelBulkEntries,
  parseExcelBulkEntries,
} from "@/lib/export/excel-bulk-entries";
import { isReportAvailable } from "@/lib/reports/availability";
import { isRoundRobinSystem, isSystem } from "@/lib/tournament-types";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import type { StagePairingSystem } from "@/generated/prisma/client";
import {
  buildStagePipelineExport,
  type StageWorkbookRound,
} from "@/lib/export/stage-workbook";
import { stageRoundLabel } from "@/lib/stages/round-label";
import { loadReportRoundNumbers } from "@/lib/stages/completed-rounds";
import { getTranslations } from "next-intl/server";
import { errorResponse } from "@/lib/api-error";
import { authed, route } from "@/lib/api/route";
import { inLeagueSeason } from "@/lib/league/season-fact";
import {
  EXCEL_TOURNAMENT_INCLUDE,
  SEASON_FACT_OMIT,
  createExcelReportContext,
  getExcelReport,
} from "@/lib/export/excel-reports";

function isReportType(type: string): type is ReportType {
  return REPORT_TYPES.some((r) => r.key === type);
}

/** `REPORT_TYPES[].roundSpecific`: the toolbar round picker and the bulk-print round gate. */
function isRoundSpecific(type: string | null): boolean {
  return REPORT_TYPES.find((r) => r.key === type)?.roundSpecific === true;
}

// Returns raw Responses (xlsx downloads, plain-text 4xx); route() passes them
// through untouched and only maps thrown errors.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/excel",
  { ns: "apiError" },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));
    const url = new URL(request.url);
    const bulk = url.searchParams.get("bulk");
    const reportsParam = url.searchParams.get("reports");
    const type = url.searchParams.get("type") as ReportType | null;
    const roundParam = url.searchParams.get("round");
    // Bulk needs a reports list, like the page's bulk print; `?bulk=true`
    // without one is the single report of `?type=`.
    const bulkMode = bulk === "true" && !!reportsParam;

    // Single mode: a known report type with an Excel builder. A print-only
    // type (name cards, protocols, prize list) has none: 400, as bulk refuses it.
    if (!bulkMode && !getExcelReport(type)) {
      return new Response(tApi("invalidReportType"), { status: 400 });
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      include: EXCEL_TOURNAMENT_INCLUDE,
      omit: SEASON_FACT_OMIT,
    });

    if (!tournament) {
      return new Response(tApi("tournamentNotFound"), { status: 404 });
    }

    // ─── Multi-stage pipelines ────────────────────────────────────────────
    // A pipeline has no meaningful whole-tournament table: round numbering is
    // continuous across stages, so one standings/crosstable sheet would fold the
    // knockout's games into the qualifier's Buchholz (the same reason
    // GET /standings refuses an unscoped answer). The stage-aware workbook — one
    // sheet per stage plus the combined "Gesamtwertung" — replaces exactly those
    // report types, and is appended to a bulk workbook. Every other report
    // (starting rank, per-round pairings/results, statistics, …) is unaffected:
    // round numbers are global, so a round-scoped sheet needs no stage awareness.
    //
    // A single-stage tournament never reaches any of this and its workbooks stay
    // byte-identical (`excel-stage-sheets.test.ts` pins that).
    const stages = await db.stage.findMany({
      where: { tournamentId: id },
      orderBy: { index: "asc" },
    });
    // A single-stage round robin can be grouped (review finding 2 of A12): its
    // whole-tournament tables are the stage's grouped sheet (one standings
    // block per group), without the combined ranking a pipeline has. Only a
    // round robin pays the group count.
    // A plain WAM whose players carry two or more group labels likewise
    // (final review, finding 2): its stage sheet is the WAM group tables.
    const groupedSingleStage =
      stages.length === 1 &&
      (isRoundRobinSystem(stages[0].pairingSystem)
        ? (await db.stageGroup.count({ where: { stageId: stages[0].id } })) > 0
        : isSystem(stages[0].pairingSystem, "WAM") && (await loadWamGroupScopes(id, stages[0].id)) !== null);
    const multiStage = stages.length > 1 || groupedSingleStage;
    // Whole-tournament score tables (standings, standings-2col, crosstable,
    // progress): stage workbook for a pipeline. A single-stage KNOCKOUT /
    // KNOCKOUT_TEAM builds them ranked by the bracket (F-B6), like the page,
    // and its progress table bracket round by bracket round (F-C3). Own-key
    // lookup, so `?type=constructor` is not one.
    const isWholeTournamentTable = (reportType: string | null) =>
      getExcelReport(reportType)?.wholeTournamentTable === true;

    const ctx = createExcelReportContext({ tournamentId: id, tournament });
    const { tournamentInfo } = ctx;
    // The played rounds as the reports page offers them (a league round
    // robin's table rounds too — the one loader, Phase 3 review finding 2).
    const completedRounds = await loadReportRoundNumbers(id, tournament, tournament.roundsList);

    // A report the reports page does not offer for this tournament (team and
    // knockout types, FIDE-only reports of an unrated tournament;
    // `isReportAvailable`, the toolbar's rule) has nothing to export.
    const available = (reportType: ReportType) =>
      isReportAvailable(reportType, {
        tournamentType: tournament.type,
        ratedFide: tournament.ratedFide,
        leagueSeason: inLeagueSeason(tournament),
      });
    if (!bulkMode && !available(type!)) {
      return new Response(`${tApi("reportUnavailable")}: ${type}`, {
        status: 400,
      });
    }

    const defaultRound =
      completedRounds.length > 0
        ? completedRounds[completedRounds.length - 1]
        : 1;
    const selectedRound = roundParam ? parseInt(roundParam, 10) : defaultRound;

    // One sheet per stage + the combined "Gesamtwertung", for a pipeline only.
    const buildStageSheets = async (workbook?: ExcelJS.Workbook) => {
      const tReports = await getTranslations("reports");
      // Root translator: stage round labels resolve fully-qualified keys
      // (`stages.roundLabel.*` for score rounds, `knockout.roundLabel.*` for
      // bracket rounds), so it must not be pinned to one namespace.
      const tRoot = await getTranslations();

      const roundByNumber = new Map(
        tournament.roundsList.map((round) => [round.roundNumber, round]),
      );
      const stageWorkbookRounds: StageWorkbookRound[] = tournament.roundsList.map(
        (round) => ({
          roundNumber: round.roundNumber,
          stageId: round.stageId,
          status: round.status,
          pairings: round.pairings,
          teamPairings: round.teamPairings.map((tp) => ({
            homeTeam: tp.homeTeam,
            awayTeam: tp.awayTeam,
            homeScore: tp.homeScore,
            awayScore: tp.awayScore,
            boardPairings: tp.boardPairings,
          })),
        }),
      );

      return buildStagePipelineExport({
        tournament,
        tournamentInfo,
        stages,
        rounds: stageWorkbookRounds,
        workbook,
        client: db,
        overall: !groupedSingleStage,
        labels: {
          overallSheet: tReports("stageOverallSheet"),
          overallTitle: tReports("stageOverallTitle"),
          overallPartial: tReports("stageOverallPartial"),
          statusWithdrawn: tReports("stageStatusWithdrawn"),
          statusCompeting: tReports("stageStatusCompeting"),
          standingsTitle: (stageName) =>
            tReports("stageSheetStandings", { stage: stageName }),
          resultsTitle: (stageName) =>
            tReports("stageSheetResults", { stage: stageName }),
          rankingTitle: tReports("stageSheetRanking"),
          roundLabel: (round, stage) => {
            const row = roundByNumber.get(round.roundNumber);
            return stageRoundLabel(
              {
                round: {
                  roundNumber: round.roundNumber,
                  koBracketType: row?.koBracketType ?? null,
                  koRoundIndex: row?.koRoundIndex ?? null,
                  koTiebreakStage: row?.koTiebreakStage ?? null,
                },
                stage: {
                  name: stage.name,
                  pairingSystem: stage.pairingSystem as StagePairingSystem,
                  isPlayoff: stage.isPlayoff,
                },
                multiStage: true,
                totalRounds: tournament.koTotalRounds ?? undefined,
                stageRoundNumbers: tournament.roundsList
                  .filter((r) => r.stageId === stage.id)
                  .map((r) => r.roundNumber),
              },
              tRoot,
            );
          },
        },
      });
    };

    // --- Bulk mode: multiple reports in one workbook ---
    // A bulk request never silently builds less than it asked for: an entry
    // that cannot be built is refused by name (the whole request, 400), so a
    // workbook is never missing a sheet or empty. Bulk print prints nothing
    // for such an entry (a page cannot answer an error).
    if (bulkMode) {
      // Identical entries come back once (excel-bulk-entries.ts).
      const entries = parseExcelBulkEntries(reportsParam!);

      // A round-specific entry needs its round (`type:round`, as the bulk
      // dialog sends it); single mode defaults the round, bulk does not
      // guess. A round that does not exist builds the empty sheet, like
      // single mode and the page.
      const roundless = entries.find((e) => isRoundSpecific(e.type) && !e.round);
      if (roundless) {
        const tTournament = await getTranslations("tournamentApi");
        return new Response(
          `${tTournament("invalidRoundParameter")}: ${roundless.type}`,
          { status: 400 },
        );
      }

      // Refused by name, like single mode: a type the page does not offer for
      // this tournament (the bulk dialog never lists one).
      const unavailable = entries.find(
        (e) => isReportType(e.type) && !available(e.type),
      );
      if (unavailable) {
        return new Response(`${tApi("reportUnavailable")}: ${unavailable.type}`, {
          status: 400,
        });
      }

      // Refused by name, never skipped: types without an Excel builder
      // (print-only, unknown; the bulk dialog's Excel mode lists neither).
      // Each type named once, in request order.
      const named = (pick: (type: string) => boolean) => [
        ...new Set(entries.filter((e) => pick(e.type)).map((e) => e.type)),
      ];
      const unbuildable = named((t) => !getExcelReport(t));
      if (unbuildable.length > 0) {
        return new Response(
          `${tApi("invalidReportType")}: ${unbuildable.join(", ")}`,
          { status: 400 },
        );
      }

      // A pipeline answers its whole-tournament tables with the stage sheets
      // appended below (so its workbook is never empty).
      const planned = entries.flatMap((entry) => {
        const report = getExcelReport(entry.type)!;
        if (report.wholeTournamentTable && multiStage) return [];
        const roundData = entry.round
          ? tournament.roundsList.find((r) => r.roundNumber === entry.round)
          : undefined;
        return [{ report, round: entry.round, roundData }];
      });

      // More distinct entries than the tournament can legitimately offer:
      // refused before anything is built.
      const max = maxExcelBulkEntries(tournament.roundsList.length, {
        leagueDivision: available("league-top-scorers"),
      });
      if (planned.length > max) {
        return new Response(
          tApi("bulkReportsLimit", { count: planned.length, max }),
          { status: 400 },
        );
      }

      // Entries may name the same sheet (standings and standings-2col share
      // a builder) and player/stage names may be illegal: the workbook makes
      // every name legal and unique.
      const bulkWb = new SafeSheetWorkbook();

      for (const { report, round, roundData } of planned) {
        await report.build(ctx, {
          round: round ?? defaultRound,
          roundData,
          workbook: bulkWb,
        });
      }

      // A pipeline always gets its per-stage sheets + Gesamtwertung, whichever
      // reports were ticked: they are the only honest standings a multi-stage
      // event has, and they replace the whole-tournament entries.
      if (multiStage) {
        await buildStageSheets(bulkWb);
      }

      const buffer = await bulkWb.xlsx.writeBuffer();
      return new Response(buffer as ArrayBuffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${slugify(tournament.name)}-bulk.xlsx"`,
        },
      });
    }

    // --- Single report mode ---
    const roundData = tournament.roundsList.find(
      (r) => r.roundNumber === selectedRound,
    );

    // A pipeline answers the three whole-tournament table reports with the
    // stage-aware workbook instead — same download button, honest content.
    if (multiStage && type && isWholeTournamentTable(type)) {
      const stageWb = await buildStageSheets(new SafeSheetWorkbook());
      const stageBuffer = await stageWb.xlsx.writeBuffer();
      return new Response(stageBuffer as ArrayBuffer, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${slugify(tournament.name)}-stages.xlsx"`,
        },
      });
    }

    // KO + pipelines were answered above (400 / stage workbook) for the
    // whole-tournament tables, a type without an Excel builder at the top.
    // The safe workbook leaves legal names untouched; it only renames what
    // ExcelJS would throw on (e.g. a player card for "A/B").
    const report = getExcelReport(type)!;
    const workbook = await report.build(ctx, {
      round: selectedRound,
      roundData,
      workbook: new SafeSheetWorkbook(),
    });

    if (!workbook) {
      return errorResponse(500, tApi("failedToGenerateWorkbook"), {
        route: "GET /api/tournaments/[id]/export/excel",
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const slug = slugify(tournament.name);
    const roundSuffix = isRoundSpecific(type) ? `-round-${selectedRound}` : "";
    const filename = `${slug}-${type}${roundSuffix}.xlsx`;

    return new Response(buffer, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
