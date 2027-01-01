// src/lib/export/excel-reports.ts
//
// Report registry behind GET /api/tournaments/[id]/export/excel
// (docs/plans/maintainability-refactoring.md, Issue 3, step C1).
//
// The route loads the tournament once and builds an `ExcelReportContext`;
// every report type has one entry in `EXCEL_REPORTS` (a builder, or null for
// print-only types), used by both the single (`?type=`) and the bulk
// (`?bulk=true&reports=`) mode. The mode-specific guards (which bulk entries
// are refused, the KO gate, the multi-stage substitution) stay in the
// route; the per-type flags they read live on the entries.
//
// The dashboard reports page is the reference for the data: every report
// loads through the page's standings loader (`loadScoreStandings`) and the
// shared builders of `src/lib/reports/report-data.ts` and
// `src/lib/reports/crosstable-rounds.ts`. Pinned by
// `src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx`.
import type ExcelJS from "exceljs";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import { tableRuleOf } from "@/lib/league/played-matches";
import { leagueTableNotes, type LeagueTableNote } from "@/lib/league/table-notes";
import { loadLeagueTableNotes, loadTeamPenalties } from "@/lib/league/penalties";
import { getTranslations } from "next-intl/server";
import type {
  GameResult,
  Prisma,
  RoundStatus,
  SortingDisplay,
  TimeControlType,
} from "@/generated/prisma/client";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isOtherFormat } from "@/lib/match-format/sections";
import { getPlayerRating } from "@/lib/pairing/converter";
import { resolveChess960Sp } from "@/lib/chess960";
import { isBracketSystem, isKnockoutTournament, isTeamTournament } from "@/lib/tournament-types";
import { divisionZones, hasZones, showsDivisionZones } from "@/lib/league/zones";
import { zoneText, type ZoneLabels } from "@/components/league/zone-marker";
import type { KoTranslator } from "@/lib/knockout/ranking";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import {
  buildTitleCertificates,
  type TitleCertificate,
} from "@/lib/fide/title-certificate";
import {
  achievedNormLabel,
  arbiterReportCounts,
  buildNormEligibilities,
  buildPlayerCards,
  normAchievers,
  sortNormEligibilities,
} from "@/lib/reports/report-data";
import {
  crosstableReportRows,
  crosstableRoundsOf,
  loadTeamCrosstableRounds,
  teamCrosstableReportRows,
  teamCrosstableRoundsOf,
} from "@/lib/reports/crosstable-rounds";
import {
  buildFideRatingReport,
  type FideRatingReport,
  type FideRatingReportGameInput,
} from "@/lib/export/fide-rating-report";
import {
  buildAlphabeticalWorkbook,
  buildArbiterReportWorkbook,
  buildCrosstableWorkbook,
  buildFideRatingReportWorkbook,
  buildIT1Workbook,
  buildIT3Workbook,
  buildLeagueTeamSeasonWorkbook,
  buildLeagueTopScorersWorkbook,
  buildKnockoutProgressWorkbook,
  buildNormListWorkbook,
  buildPairingsWorkbook,
  buildPlayerCardsWorkbook,
  buildProgressWorkbook,
  buildResultsWorkbook,
  buildStandingsWorkbook,
  buildStartingRankWorkbook,
  buildStatisticsWorkbook,
  buildTeamProgressWorkbook,
  type Chess960ExportInfo,
  type IT1TournamentInfo,
  type IT3TournamentInfo,
  type KnockoutProgressWorkbookLabels,
  type ProgressWorkbookLabels,
} from "@/lib/export/excel";
import { rankStandingsByBracket } from "@/lib/standings/bracket-ranks";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import {
  loadProgressTable,
  loadTeamProgressTable,
} from "@/lib/reports/progress-data";
import { loadKnockoutProgressTable } from "@/lib/reports/knockout-progress-data";
import { knockoutProgressColumnLabel } from "@/lib/reports/knockout-progress";
import { buildStatistics } from "@/lib/reports/statistics";
import type { ReportType } from "@/lib/reports/format";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { resolveMatchFacts } from "@/lib/league/match-facts-load";
import { matchFactsLine } from "@/lib/league/match-facts";
import type { PrintOnlyReportType } from "@/lib/reports/excel-support";
import {
  leagueReportNotes,
  loadLeagueTeamSeason,
  loadLeagueTopScorers,
  type LeagueReportNote,
} from "@/lib/reports/league-reports";
import {
  playerListExtrasFor,
  playerListOptionalColumns,
  type PlayerListExtras,
  type PlayerListOptionalColumns,
} from "@/lib/reports/player-list-extras";

/** The include of the route's one tournament query. */
export const EXCEL_TOURNAMENT_INCLUDE = {
  // The table rule (team leagues, Phase 3 review finding 2): a league season's kind
  // (the offline binary's `remoteLeagueSeason` comes through the query's `omit`, an include takes relations only).
  event: { select: { kind: true } },
  players: {
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      dwzIndex: true,
      fideId: true,
      nationalId: true,
      federation: true,
      club: true,
      klassenstufe: true,
      // The start lists' remark column (never the staff remark).
      publicRemark: true,
      sex: true,
      active: true,
      birthDate: true,
      startingRank: true,
      kFactor: true,
      ratingInternationalAtStart: true,
    },
  },
  teams: {
    orderBy: { startingRank: "asc" },
    include: {
      members: {
        orderBy: { boardNumber: "asc" },
        include: { player: { select: { id: true, name: true } } },
      },
    },
  },
  roundsList: {
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        include: {
          // ratingInternational: the opponent rating of the player cards.
          whitePlayer: {
            select: { id: true, name: true, startingRank: true, ratingInternational: true },
          },
          blackPlayer: {
            select: { id: true, name: true, startingRank: true, ratingInternational: true },
          },
        },
      },
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        include: {
          // leagueClubId: the home club's venue of a league match (Phase 3).
          homeTeam: { select: { id: true, name: true, leagueClubId: true } },
          awayTeam: { select: { id: true, name: true } },
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            include: {
              whitePlayer: { select: { id: true, name: true } },
              blackPlayer: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TournamentInclude;

/** The query's `omit`: the season fact of a division checked out to the offline binary (`inLeagueSeason`, review m1). */
export const SEASON_FACT_OMIT = { remoteLeagueSeason: false } as const;

export type ExcelTournament = Prisma.TournamentGetPayload<{
  include: typeof EXCEL_TOURNAMENT_INCLUDE;
  omit: typeof SEASON_FACT_OMIT;
}>;
export type ExcelPlayer = ExcelTournament["players"][number];
export type ExcelRound = ExcelTournament["roundsList"][number];

/**
 * A round's team matches with their date / venue line (team leagues,
 * Phase 3); an individual round has none and reads nothing.
 */
async function withFactsLines(ctx: ExcelReportContext, roundData: ExcelRound | undefined) {
  const matches = roundData?.teamPairings ?? [];
  if (!ctx.isTeam || matches.length === 0) return matches;
  const facts = await resolveMatchFacts(
    ctx.tournamentId,
    matches.map((tp) => ({ ...tp, roundNumber: roundData!.roundNumber, homeClubId: tp.homeTeam.leagueClubId ?? null })),
  );
  return matches.map((tp) => ({ ...tp, factsLine: matchFactsLine(facts.get(tp.id)) }));
}

/** Everything the report builders need, loaded once per request. */
export interface ExcelReportContext {
  /** The route's `[id]` param: the calculators and loaders are called with it. */
  tournamentId: string;
  tournament: ExcelTournament;
  tournamentInfo: ReportTournamentInfo;
  /**
   * The active players in starting-rank order with the display rating of
   * `sortingDisplay`: the starting-rank and alphabetical lists (the page
   * loads active players only).
   */
  playerRows: (ExcelPlayer & { rating: number } & PlayerListExtras)[];
  /** The start lists' optional columns, as the page shows them without a saved layout. */
  playerListColumns: PlayerListOptionalColumns;
  isTeam: boolean;
  /**
   * Chess960 export info per round: a resolved SP note (TOURNAMENT/ROUND)
   * or a per-game SP column (GAME mode).
   */
  chess960For: (
    round: { chess960Sp: number | null } | undefined,
  ) => Chess960ExportInfo | null;
  /** Localized labels for the progress-table sheet (translated on demand). */
  progressLabels: () => Promise<ProgressWorkbookLabels>;
  /** Localized labels for a knockout's progress-table sheet (F-C3). */
  knockoutProgressLabels: () => Promise<KnockoutProgressWorkbookLabels>;
}

export function createExcelReportContext({
  tournamentId,
  tournament,
}: {
  tournamentId: string;
  tournament: ExcelTournament;
}): ExcelReportContext {
  const activePlayers = tournament.players.filter((p) => p.active);

  const extrasOf = playerListExtrasFor(tournament);
  const playerRows = activePlayers.map((p) => ({
    ...p,
    rating: getPlayerRating(
      p.ratingNational,
      p.ratingInternational,
      tournament.sortingDisplay as SortingDisplay,
    ),
    ...extrasOf(p),
  }));
  const playerListColumns = playerListOptionalColumns(tournament, playerRows);

  const tournamentInfo = {
    name: tournament.name,
    type: tournament.type,
    dateFrom: tournament.dateFrom,
    dateTo: tournament.dateTo,
    location: tournament.location,
  };

  const chess960For = (round: { chess960Sp: number | null } | undefined) =>
    tournament.chess960
      ? {
          sp:
            tournament.chess960Mode === "GAME" || !round
              ? null
              : resolveChess960Sp({ tournament, round }),
          gameMode: tournament.chess960Mode === "GAME",
        }
      : null;

  const progressLabels = async (): Promise<ProgressWorkbookLabels> => {
    const t = await getTranslations("reports");
    return {
      title: t("progressTable"),
      rank: t("progressColRank"),
      name: t("progressColName"),
      team: t("progressColTeam"),
      points: t("progressColPoints"),
      matchPoints: t("progressColMatchPoints"),
      gamePoints: t("progressColGamePoints"),
      round: (round) => t("progressColRound", { round }),
      white: t("progressColorWhite"),
      black: t("progressColorBlack"),
      struckLegend: t("struckLegend"),
    };
  };

  const knockoutProgressLabels = async (): Promise<KnockoutProgressWorkbookLabels> => {
    const t = await getTranslations("reports");
    const tk = await getTranslations("knockout");
    return {
      title: t("progressTable"),
      name: t("progressColName"),
      team: t("progressColTeam"),
      place: t("progressColPlace"),
      white: t("progressColorWhite"),
      black: t("progressColorBlack"),
      tiebreak: (own, opponent) => t("progressKoTiebreak", { own, opponent }),
      won: t("progressKoWon"),
      lost: t("progressKoLost"),
      open: t("progressKoOpen"),
      column: (column, table) =>
        knockoutProgressColumnLabel(column, table, { knockout: tk as KoTranslator, reports: t as KoTranslator }),
    };
  };

  return {
    tournamentId,
    tournament,
    tournamentInfo,
    playerRows,
    playerListColumns,
    isTeam: isTeamTournament(tournament.type),
    chess960For,
    progressLabels,
    knockoutProgressLabels,
  };
}

// ─── Shared data builders ──────────────────────────────────────────────────
// Pure functions over the loaded tournament. The norm, player-card and
// crosstable data come from `src/lib/reports/` (the reports page's builders).
// Team types run the individual builders over `round.pairings` as well
// (which is empty for them), exactly like the page.

/** The round fields the data builders read; an `ExcelRound` fits. */
export interface ExcelReportRoundInput {
  roundNumber: number;
  status: RoundStatus;
  /**
   * Set on a knockout tiebreak sub-round (rapid / blitz / Armageddon, D3.5):
   * the rating report leaves its games out. Absent = a classical round.
   */
  koTiebreakStage?: string | null;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    whitePlayer: { id: string } | null;
    blackPlayer: { id: string } | null;
    result: GameResult;
    encounterResults?: unknown;
    /** A game of a match of several formats (docs/plans/match-formats.md). */
    gameFormat?: TimeControlType | null;
  }[];
  teamPairings: {
    gameFormat?: TimeControlType | null;
    homeTeam: { id: string };
    awayTeam: { id: string } | null;
    homeScore: number;
    awayScore: number;
    boardPairings: {
      whitePlayerId: string;
      blackPlayerId: string | null;
      result: GameResult;
    }[];
  }[];
}

type ArbiterInfoFields = Pick<
  ExcelTournament,
  | "federation"
  | "timeControl"
  | "timeControlType"
  | "rounds"
  | "chiefArbiter"
  | "chiefArbiterFideId"
  | "deputyChiefArbiter"
  | "arbiters"
>;

/** Tournament header of the IT3 and arbiter-report sheets. */
export function buildArbiterReportInfo(
  tournament: ArbiterInfoFields,
  tournamentInfo: ReportTournamentInfo,
): IT3TournamentInfo {
  return {
    ...tournamentInfo,
    federation: tournament.federation,
    timeControl: tournament.timeControl,
    timeControlType: tournament.timeControlType,
    rounds: tournament.rounds,
    chiefArbiter: tournament.chiefArbiter,
    chiefArbiterFideId: tournament.chiefArbiterFideId,
    deputyChiefArbiter: tournament.deputyChiefArbiter,
    arbiters: tournament.arbiters
      ? tournament.arbiters.split(",").map((s) => s.trim()).filter(Boolean)
      : [],
  };
}

/** Title-result (IT1) certificates + the tournament info the report needs. */
export function buildIt1Data(
  tournament: Omit<ArbiterInfoFields, "deputyChiefArbiter" | "arbiters"> & {
    players: ExcelPlayer[];
    roundsList: ExcelReportRoundInput[];
  },
  tournamentInfo: ReportTournamentInfo,
): { certificates: TitleCertificate[]; it1Info: IT1TournamentInfo } {
  const certificates = buildTitleCertificates(
    // The whole roster: games against a withdrawn opponent are norm games.
    tournament.players.map((p) => ({
      id: p.id,
      name: p.name,
      fideId: p.fideId,
      federation: p.federation,
      title: p.title,
      ratingInternational: p.ratingInternational,
      birthDate: p.birthDate,
      sex: p.sex,
      active: p.active,
    })),
    tournament.roundsList
      .filter((r) => r.status === "COMPLETED")
      .map((r) => ({
        roundNumber: r.roundNumber,
        pairings: r.pairings.map((pr) => ({
          whitePlayerId: pr.whitePlayerId,
          blackPlayerId: pr.blackPlayerId,
          result: pr.result,
          encounterResults: pr.encounterResults,
          gameFormat: pr.gameFormat,
        })),
      })),
  );
  const it1Info = {
    ...tournamentInfo,
    federation: tournament.federation,
    timeControl: tournament.timeControl,
    timeControlType: tournament.timeControlType,
    rounds: tournament.rounds,
    chiefArbiter: tournament.chiefArbiter,
    chiefArbiterFideId: tournament.chiefArbiterFideId,
  };
  return { certificates, it1Info };
}

/**
 * FIDE rating report (RTG): FIDE rates game-by-game, so team types feed
 * board-level games and individual types their pairings — one flat list.
 * Rounds are global across a multi-stage pipeline (same rating period),
 * so no stage awareness is needed. Numbers come from
 * buildFideRatingReport → computeEloChange (single source of the ΔR).
 * A knockout tiebreak sub-round (`koTiebreakStage`: rapid, blitz,
 * Armageddon) is left out — individual games and team boards alike — as by
 * the standings' Elo preview, the DWZ preview and the DWZ export: those
 * games are not played at the tournament's time control.
 */
export function buildRatingReportData(
  tournament: Pick<
    ExcelTournament,
    | "type"
    | "name"
    | "federation"
    | "location"
    | "dateFrom"
    | "dateTo"
    | "timeControl"
    | "timeControlType"
  > & { players: ExcelPlayer[]; roundsList: ExcelReportRoundInput[] },
): FideRatingReport {
  const isTeam = isTeamTournament(tournament.type);
  const games: FideRatingReportGameInput[] = [];
  for (const round of tournament.roundsList) {
    if (round.status !== "COMPLETED") continue;
    if (round.koTiebreakStage != null) continue;
    if (isTeam) {
      for (const teamPairing of round.teamPairings) {
        if (isOtherFormat(teamPairing, tournament.timeControlType)) continue;
        for (const board of teamPairing.boardPairings) {
          games.push({
            roundNumber: round.roundNumber,
            whitePlayerId: board.whitePlayerId,
            blackPlayerId: board.blackPlayerId,
            result: board.result,
          });
        }
      }
    } else {
      for (const pairing of round.pairings.flatMap(expandEncounter)) {
        if (isOtherFormat(pairing, tournament.timeControlType)) continue;
        games.push({
          roundNumber: round.roundNumber,
          whitePlayerId: pairing.whitePlayerId,
          blackPlayerId: pairing.blackPlayerId,
          result: pairing.result,
        });
      }
    }
  }
  return buildFideRatingReport(
    {
      name: tournament.name,
      federation: tournament.federation,
      location: tournament.location,
      dateFrom: tournament.dateFrom,
      dateTo: tournament.dateTo,
      timeControl: tournament.timeControl,
      timeControlType: tournament.timeControlType,
    },
    // The whole roster: games against a withdrawn player still count, and
    // the builder keeps a row for every withdrawn player who played.
    tournament.players.map((player) => ({
      id: player.id,
      name: player.name,
      fideId: player.fideId,
      federation: player.federation,
      // Ro is the start-of-tournament snapshot where one exists.
      rating: resolveStartRating(
        player.ratingInternationalAtStart,
        player.ratingInternational,
      ),
      kFactor: player.kFactor,
      active: player.active,
    })),
    games,
  );
}

/** The COMPLETED rounds, as the reports page's crosstable query returns them. */
function completedRounds<R extends { status: RoundStatus }>(rounds: readonly R[]): R[] {
  return rounds.filter((r) => r.status === "COMPLETED");
}

// ─── Report registry ───────────────────────────────────────────────────────

/** What one report entry is asked to build. */
export interface ExcelReportTarget {
  /**
   * The round the report is about: `?round=` (or the latest completed round)
   * in single mode, the entry's `type:round` (same fallback) in bulk mode.
   * Unparsable input stays NaN, as before.
   */
  round: number;
  /** The loaded round with that number, if any. */
  roundData: ExcelRound | undefined;
  /** Bulk mode appends to this workbook; single mode builds a fresh one. */
  workbook?: ExcelJS.Workbook;
}

export type ExcelReportBuilder = (
  ctx: ExcelReportContext,
  target: ExcelReportTarget,
) => Promise<ExcelJS.Workbook | undefined>;

/**
 * One registry entry: the builder, which builds the same sheet in single and
 * bulk mode, plus the flag the route's mode-specific guards read. A bulk
 * entry of a round-specific type (`REPORT_TYPES[].roundSpecific`) must name
 * its round (the route answers 400 otherwise) and builds an empty sheet for a
 * round that does not exist (route).
 */
export interface ExcelReportDef {
  build: ExcelReportBuilder;
  /**
   * A whole-tournament score table. The route answers it with the stage
   * workbook on a multi-stage pipeline (single mode) and drops the bulk entry
   * on a pipeline, whose stage sheets are appended instead. A single-stage
   * KNOCKOUT / KNOCKOUT_TEAM gets its standings and crosstable ranked by the
   * bracket, like the page (F-B6); its progress table is not offered. Client twin: `WHOLE_TOURNAMENT_TABLE_REPORT_TYPES`
   * (src/lib/reports/excel-support.ts; a test keeps them equal).
   */
  wholeTournamentTable?: true;
}

/**
 * Score table up to the round, a knockout's rows ranked by the bracket
 * (F-B6): the page's standings views.
 */
const standingsReport: ExcelReportBuilder = async (ctx, { round, workbook }) => {
  const { tournamentId: id, isTeam } = ctx;
  const system = ctx.tournament.type;
  const standings = isTeam
    ? null
    : await rankStandingsByBracket(await loadScoreStandings(id, false, round), id, system, { upToRound: round });
  const teamStandings = isTeam
    ? await rankStandingsByBracket(await loadScoreStandings(id, true, round), id, system, { upToRound: round })
    : null;
  return buildStandingsWorkbook(
    ctx.tournamentInfo,
    standings,
    teamStandings,
    isTeam,
    round,
    workbook,
    teamStandings ? await leagueNotesForExcel(id, teamStandings.rows, round, ctx.tournament.leagueWithdrawnLast, teamStandings.reportCounts) : undefined,
    teamStandings ? await leagueZonesForExcel(ctx.tournament, teamStandings.rows) : undefined,
  );
};

/**
 * Team leagues: the promotion / relegation zone of each row of a division's
 * table (the page's rule, `showsDivisionZones` + `divisionZones`), as the
 * marker's translated text; undefined (no "Zone" column) for every other
 * table. The route answers a pipeline or a grouped stage with the stage
 * workbook, so this is always a division's own single table.
 */
async function leagueZonesForExcel(
  tournament: ExcelTournament,
  rows: TeamStandingsResult["rows"],
): Promise<string[] | undefined> {
  const shown =
    showsDivisionZones({ type: tournament.type, multiStage: false, grouped: false, bracketRanked: isBracketSystem(tournament.type) }) &&
    hasZones(tournament);
  if (!shown) return undefined;
  const tl = await getTranslations("league");
  const labels: ZoneLabels = {
    promotion: tl("zones.promotion"),
    relegation: tl("zones.relegation"),
    undecided: tl("zones.undecided"),
    legendTitle: tl("zones.legend"),
    playoffPromotion: tl("zones.playoffPromotion"),
    playoffRelegation: tl("zones.playoffRelegation"),
  };
  return divisionZones(rows, tournament).map((mark) => (mark.zone ? zoneText(mark, labels) : ""));
}

/**
 * Team leagues (Phase 2b): the footnotes of a division's table in the
 * export — point deductions, the § 15 (6) deduction, withdrawn teams last —
 * the same notes the pages show (`leagueTableNotes`).
 */
async function leagueNotesForExcel(
  tournamentId: string,
  rows: TeamStandingsResult["rows"],
  round: number,
  withdrawnLast: boolean,
  /** Phase 5 review M1: the captain results awaiting approval the table counts (the export is the director's: marked). */
  reports?: TeamStandingsResult["reportCounts"],
): Promise<{ title: string; lines: string[] } | undefined> {
  const penalties = rows.some((r) => r.penalty) ? await loadTeamPenalties(tournamentId) : [];
  return translateLeagueNotes(leagueTableNotes(rows, penalties, { withdrawnLast, upToRound: round, reports }));
}

/** A table's footnotes, translated for a sheet (none → undefined). */
async function translateLeagueNotes(notes: readonly LeagueTableNote[] | undefined): Promise<{ title: string; lines: string[] } | undefined> {
  if (!notes || notes.length === 0) return undefined;
  const tn = await getTranslations("league.notes");
  return { title: tn("title"), lines: notes.map((n) => tn(n.key, n.params)) };
}

/**
 * Every report type, total by design: a new `ReportType` does not compile
 * until it gets an entry here. `null` = no Excel export (print-only types):
 * single mode answers 400, a bulk entry is refused by name (400). Which entries are `null` is fixed by
 * `PRINT_ONLY_REPORT_TYPES` (src/lib/reports/excel-support.ts, the client's
 * `hasExcelExport`), so the two cannot drift.
 */
export const EXCEL_REPORTS: {
  [K in ReportType]: K extends PrintOnlyReportType ? null : ExcelReportDef;
} = {
  "starting-rank": {
    build: (ctx, { workbook }) =>
      buildStartingRankWorkbook(
        ctx.tournamentInfo,
        ctx.playerRows,
        workbook,
        ctx.tournament.isSchoolTournament,
        ctx.playerListColumns,
      ),
  },
  alphabetical: {
    build: (ctx, { workbook }) =>
      buildAlphabeticalWorkbook(
        ctx.tournamentInfo,
        ctx.playerRows,
        workbook,
        ctx.tournament.isSchoolTournament,
        ctx.playerListColumns,
      ),
  },
  pairings: {
    build: async (ctx, { round, roundData, workbook }) =>
      buildPairingsWorkbook(
        ctx.tournamentInfo,
        roundData?.pairings ?? [],
        round,
        await withFactsLines(ctx, roundData),
        ctx.isTeam,
        workbook,
        ctx.chess960For(roundData),
      ),
  },
  results: {
    build: async (ctx, { round, roundData, workbook }) =>
      buildResultsWorkbook(
        ctx.tournamentInfo,
        roundData?.pairings ?? [],
        round,
        await withFactsLines(ctx, roundData),
        ctx.isTeam,
        workbook,
      ),
  },
  standings: { wholeTournamentTable: true, build: standingsReport },
  // Same builder, so the same "Standings RN" sheet name: in a bulk workbook
  // with both, the route's SafeSheetWorkbook names this one "Standings RN (2)".
  "standings-2col": { wholeTournamentTable: true, build: standingsReport },
  crosstable: {
    wholeTournamentTable: true,
    // Unlike standings, the crosstable is computed over all rounds: `(id)`,
    // like the page's crosstable view.
    build: async (ctx, { workbook }) => {
      const { tournament, tournamentInfo, tournamentId: id } = ctx;
      const rounds = completedRounds(tournament.roundsList);
      if (ctx.isTeam) {
        const teamStandings = await rankStandingsByBracket(await loadScoreStandings(id, true), id, tournament.type);
        // The rounds as every team crosstable reads them: a league division's
        // through `loadTeamCrosstableRounds` (its round robin's decided
        // matches of rounds not completed too, Phase 3 review finding 2), any
        // other team tournament's completed rounds as read; the struck
        // matches marked.
        const teamMatrix = teamCrosstableReportRows(
          teamStandings.rows,
          tableRuleOf(tournament).league
            ? await loadTeamCrosstableRounds(id, { type: tournament.type })
            : teamCrosstableRoundsOf(rounds, await loadStruckTeamIds(id)),
        );
        const t = await getTranslations("reports");
        // The league footnotes (review finding 12), as the pages show them.
        const notes = await translateLeagueNotes(await loadLeagueTableNotes(id, teamStandings.rows, undefined, undefined, teamStandings.reportCounts));
        return buildCrosstableWorkbook(tournamentInfo, [], teamMatrix, true, workbook, t("struckLegend"), notes);
      }
      const standings = await rankStandingsByBracket(await loadScoreStandings(id, false), id, tournament.type);
      const matrix = crosstableReportRows(standings.rows, crosstableRoundsOf(rounds));
      return buildCrosstableWorkbook(tournamentInfo, matrix, [], false, workbook);
    },
  },
  progress: {
    // A whole-tournament score table exactly like the crosstable.
    wholeTournamentTable: true,
    build: async (ctx, { workbook }) => {
      // A knockout's table runs bracket round by bracket round (F-C3), like the page.
      if (isKnockoutTournament(ctx.tournament.type)) {
        return buildKnockoutProgressWorkbook(
          ctx.tournamentInfo,
          await loadKnockoutProgressTable(ctx.tournamentId, ctx.tournament.type),
          await ctx.knockoutProgressLabels(),
          workbook,
        );
      }
      const labels = await ctx.progressLabels();
      if (ctx.isTeam) {
        const table = await loadTeamProgressTable(ctx.tournamentId);
        return buildTeamProgressWorkbook(ctx.tournamentInfo, table, labels, workbook, await translateLeagueNotes(table.notes));
      }
      return buildProgressWorkbook(ctx.tournamentInfo, await loadProgressTable(ctx.tournamentId), labels, workbook);
    },
  },
  statistics: {
    build: (ctx, { workbook }) => {
      const stats = buildStatistics(ctx.tournament.players);
      return buildStatisticsWorkbook(ctx.tournamentInfo, stats, workbook);
    },
  },
  "norm-list": {
    build: (ctx, { workbook }) => {
      const { tournament } = ctx;
      const eligibilities = sortNormEligibilities(
        buildNormEligibilities(tournament.players, completedRounds(tournament.roundsList)),
      );
      return buildNormListWorkbook(ctx.tournamentInfo, eligibilities, workbook);
    },
  },
  it1: {
    build: (ctx, { workbook }) => {
      const { certificates, it1Info } = buildIt1Data(
        ctx.tournament,
        ctx.tournamentInfo,
      );
      return buildIT1Workbook(it1Info, certificates, workbook);
    },
  },
  it3: {
    build: (ctx, { workbook }) => {
      const { tournament } = ctx;
      const it3Stats = buildStatistics(tournament.players);
      const achievers = normAchievers(
        buildNormEligibilities(tournament.players, completedRounds(tournament.roundsList)),
      ).map((e) => ({
        name: e.playerName,
        rating: e.fideRating,
        performance: e.norms.length > 0 ? e.norms[0].performanceRating : 0,
        norm: achievedNormLabel(e),
      }));
      const it3Info = buildArbiterReportInfo(tournament, ctx.tournamentInfo);
      return buildIT3Workbook(it3Info, it3Stats, achievers, workbook);
    },
  },
  "arbiter-report": {
    build: (ctx, { workbook }) => {
      const arbInfo = buildArbiterReportInfo(ctx.tournament, ctx.tournamentInfo);
      // Every registered player, withdrawn ones included, as on the page.
      const { playerCount, fideRatedCount } = arbiterReportCounts(ctx.tournament.players);
      return buildArbiterReportWorkbook(
        arbInfo,
        playerCount,
        fideRatedCount,
        workbook,
      );
    },
  },
  "player-cards": {
    build: (ctx, { workbook }) => {
      const { tournament } = ctx;
      // Every round, played or not, like the page.
      const cards = buildPlayerCards(
        tournament.players,
        tournament.roundsList,
        tournament.ratedFide,
      );
      return buildPlayerCardsWorkbook(ctx.tournamentInfo, cards, workbook);
    },
  },
  "name-cards": null,
  "game-protocols": null,
  "match-protocols": null,
  "prize-list": null,
  "rating-report": {
    build: (ctx, { workbook }) =>
      buildFideRatingReportWorkbook(
        ctx.tournamentInfo,
        buildRatingReportData(ctx.tournament),
        workbook,
      ),
  },
  // Print-only in v1: admins read the official DWZ evaluation on the page,
  // with its banner (approximated probability table).
  "official-dwz": null,
  upsets: null,
  // Team leagues (Phase 6): the print report's data (`league-reports.ts`,
  // the director's view), a division of a league season only (the route
  // refuses any other tournament through `isReportAvailable`).
  "league-top-scorers": {
    build: async (ctx, { workbook }) => {
      const data = await loadLeagueTopScorers(ctx.tournamentId);
      const notes = await translateLeagueReportNotes(
        leagueReportNotes({
          minGames: data.stats,
          officialBoards: data.stats.officialBoards,
          struckBoards: data.stats.struckBoards,
          unconfirmedMatches: data.unconfirmedMatches,
        }),
      );
      return buildLeagueTopScorersWorkbook(ctx.tournamentInfo, data, notes, workbook);
    },
  },
  "league-team-season": {
    build: async (ctx, { workbook }) => {
      const data = await loadLeagueTeamSeason(ctx.tournamentId);
      const notes = await translateLeagueReportNotes(leagueReportNotes(data));
      const t = await getTranslations("reports");
      return buildLeagueTeamSeasonWorkbook(ctx.tournamentInfo, data.teams, notes, workbook, {
        home: t("leagueSeasonHome"),
        away: t("leagueSeasonAway"),
        bye: t("leagueSeasonBye"),
        unconfirmed: t("leagueSeasonUnconfirmed"),
        postponed: t("leagueSeasonPostponed"),
        substitute: t("leagueSeasonSubstitute"),
        inactive: t("leagueSeasonInactive"),
        withdrawn: t("leagueSeasonWithdrawn"),
      });
    },
  },
};

/** The league reports' footnotes, translated for a sheet (as the print report shows them). */
async function translateLeagueReportNotes(notes: readonly LeagueReportNote[]): Promise<{ title: string; lines: string[] } | undefined> {
  if (notes.length === 0) return undefined;
  const t = await getTranslations("reports");
  const tn = await getTranslations("league.notes");
  return {
    title: tn("title"),
    lines: notes.map((n) => (n.ns === "league.notes" ? tn(n.key, n.params) : t(n.key, n.params))),
  };
}

/**
 * Registry lookup for a raw `type` string; undefined for unknown types and
 * for types without an Excel export. Own keys only: bulk entries are not
 * validated, and an inherited key ("constructor", "toString", …) must be
 * refused like any other unknown type.
 */
export function getExcelReport(
  type: string | null | undefined,
): ExcelReportDef | undefined {
  if (type == null || !Object.hasOwn(EXCEL_REPORTS, type)) return undefined;
  return EXCEL_REPORTS[type as ReportType] ?? undefined;
}
