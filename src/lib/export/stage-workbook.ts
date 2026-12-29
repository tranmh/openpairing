// src/lib/export/stage-workbook.ts
import type ExcelJS from "exceljs";
import type { Stage, Tournament } from "@/generated/prisma/client";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { loadEntrantNames, loadStageStandings } from "@/lib/stages/standings";
import { isSystem, isBracketSystem } from "@/lib/tournament-types";
import type { StageExecutor } from "@/lib/stages/types";
import { isStageError } from "@/lib/stages/types";
import {
  buildStagePipelineWorkbook,
  type IndividualPairing,
  type StageOverallRow,
  type StageOverallSheet,
  type StagePipelineSheet,
  type TeamMatch,
  type TournamentInfo,
} from "./excel";

/**
 * Assembles the Excel workbook of a multi-stage pipeline: one sheet per stage plus
 * the combined "Gesamtwertung" (docs/plans/multi-stage-pipeline.md §Exports).
 *
 * This is the DB-facing half; `buildStagePipelineWorkbook` in `./excel.ts` is the
 * pure half that writes cells. The split keeps the ~900-line export route free of
 * stage logic and makes the per-stage table choice testable against fake loaders.
 *
 * Which table a stage gets is decided by the STAGE's pairing system, never by
 * `tournament.type` (which is pinned to stage 0's system and says "SWISS" for a
 * whole Swiss→KO event):
 *  - score / grouped stage → `loadStageStandings`, i.e. the very same calculator
 *    output the standings UI shows for that stage, scoped to its rounds + roster;
 *  - bracket stage (knockout / placement / a Stichkampf that is a KO) → its games
 *    round by round under the stage's own round LABELS, plus the bracket ranking.
 *
 * **Fail-soft per stage**, mirroring `loadFinalRanking`: a stage whose transition
 * never ran raises `EMPTY_ROSTER`, and an export must still deliver the stages that
 * WERE played rather than 500 on the whole workbook. Such a stage contributes an
 * empty table.
 */

/** A round as the export route already loads it, plus its stage + label inputs. */
export interface StageWorkbookRound {
  roundNumber: number;
  stageId: string | null;
  status: string;
  pairings: IndividualPairing[];
  teamPairings: TeamMatch[];
}

/**
 * Every user-visible string that is not tournament data, already translated by
 * the route (`getTranslations`) — this module, like every other exporter, holds no
 * translator of its own.
 */
export interface StageWorkbookLabels {
  overallSheet: string;
  overallTitle: string;
  overallPartial: string;
  statusWithdrawn: string;
  statusCompeting: string;
  /** Report title of a score/grouped stage sheet, given the stage name. */
  standingsTitle: (stageName: string) => string;
  /** Report title of a bracket stage sheet, given the stage name. */
  resultsTitle: (stageName: string) => string;
  /** Section title above a bracket's final ranking. */
  rankingTitle: string;
  /** Rendered round label ("Viertelfinale", "Runde 5 (Vorrunde)", "Stichkampf"). */
  roundLabel: (round: StageWorkbookRound, stage: Stage) => string;
}

export interface StageWorkbookArgs {
  tournament: Tournament;
  tournamentInfo: TournamentInfo;
  /** Every stage of the pipeline; sorted by `index` internally. */
  stages: Stage[];
  rounds: StageWorkbookRound[];
  labels: StageWorkbookLabels;
  workbook?: ExcelJS.Workbook;
  client?: StageExecutor;
  /**
   * Append the combined ranking sheet (default). `false` for the grouped
   * implicit stage of a single-stage round robin: there is no pipeline to
   * combine, and groups that never met have no overall places.
   */
  overall?: boolean;
}

/** Rounds of a stage that actually hold games, in play order. */
function stageRounds(
  rounds: StageWorkbookRound[],
  stageId: string,
): StageWorkbookRound[] {
  return rounds
    .filter(
      (round) =>
        round.stageId === stageId &&
        (round.pairings.length > 0 || round.teamPairings.length > 0),
    )
    .sort((a, b) => a.roundNumber - b.roundNumber);
}

export async function buildStagePipelineExport(
  args: StageWorkbookArgs,
): Promise<ExcelJS.Workbook> {
  const { tournamentInfo, labels, rounds } = args;
  const stages = [...args.stages].sort((a, b) => a.index - b.index);
  const sheets: StagePipelineSheet[] = [];

  for (const stage of stages) {
    if (isBracketSystem(stage.pairingSystem)) {
      const ranking = await bracketRanking(stage, args);
      sheets.push({
        kind: "results",
        sheetName: stage.name,
        reportTitle: labels.resultsTitle(stage.name),
        isTeam: isSystem(stage.pairingSystem, "KNOCKOUT_TEAM"),
        rounds: stageRounds(rounds, stage.id).map((round) => ({
          label: labels.roundLabel(round, stage),
          pairings: round.pairings,
          teamPairings: round.teamPairings,
        })),
        ...(ranking.length > 0
          ? { ranking, rankingTitle: labels.rankingTitle }
          : {}),
      });
      continue;
    }

    const standings = await stageScoreStandings(stage, args);
    if (standings === null) {
      sheets.push({
        kind: "score",
        sheetName: stage.name,
        reportTitle: labels.standingsTitle(stage.name),
        isTeam: false,
        standings: null,
        teamStandings: null,
      });
      continue;
    }
    sheets.push(standings);
  }

  const overall = args.overall === false ? null : await overallSheet(args);

  return buildStagePipelineWorkbook(
    tournamentInfo,
    sheets,
    overall,
    args.workbook,
  );
}

/** Bracket ranking rows (rank + name); empty when the stage cannot be ranked. */
async function bracketRanking(
  stage: Stage,
  args: StageWorkbookArgs,
): Promise<{ rank: number; name: string }[]> {
  try {
    const standings = await loadStageStandings(args.tournament, stage, {
      client: args.client,
    });
    if (standings.variant !== "bracket") return [];
    return standings.rows.map((row) => ({ rank: row.rank, name: row.name }));
  } catch (err) {
    if (!isStageError(err)) throw err;
    return [];
  }
}

/** Score / grouped sheet for one stage, or null when the stage has no table. */
async function stageScoreStandings(
  stage: Stage,
  args: StageWorkbookArgs,
): Promise<StagePipelineSheet | null> {
  const { labels } = args;
  let standings;
  try {
    standings = await loadStageStandings(args.tournament, stage, {
      client: args.client,
    });
  } catch (err) {
    if (!isStageError(err)) throw err;
    return null;
  }

  const isTeam = standings.kind === "team";
  if (standings.variant === "grouped") {
    return {
      kind: "grouped",
      sheetName: stage.name,
      reportTitle: labels.standingsTitle(stage.name),
      isTeam,
      groups: standings.groups.map((group) => ({
        label: group.label,
        standings: isTeam ? null : (group.standings as StandingsResult),
        teamStandings: isTeam ? (group.standings as TeamStandingsResult) : null,
      })),
    };
  }
  if (standings.variant === "score") {
    return {
      kind: "score",
      sheetName: stage.name,
      reportTitle: labels.standingsTitle(stage.name),
      isTeam,
      standings: isTeam ? null : (standings.standings as StandingsResult),
      teamStandings: isTeam
        ? (standings.standings as TeamStandingsResult)
        : null,
    };
  }
  return null;
}

/** The combined "Gesamtwertung" sheet; null when no ranking can be computed. */
async function overallSheet(
  args: StageWorkbookArgs,
): Promise<StageOverallSheet | null> {
  const { labels } = args;
  let ranking;
  try {
    ranking = await loadFinalRanking(args.tournament, args.client);
  } catch (err) {
    // A pipeline with no Stage row at all (broken backfill invariant) must not
    // take the whole export down — the per-stage sheets are still valid.
    if (!isStageError(err)) throw err;
    return null;
  }

  const names = await loadEntrantNames(
    args.tournament.id,
    ranking.kind,
    args.client,
  );

  const rows: StageOverallRow[] = ranking.entries.map((entry) => ({
    rank: entry.rank,
    name: names[entry.entrantId] ?? entry.entrantId,
    score: entry.score,
    stageName: entry.exitStageName,
    stageRank: entry.exitRank,
    status: entry.withdrawn
      ? labels.statusWithdrawn
      : entry.stillCompeting
        ? labels.statusCompeting
        : "",
  }));

  return {
    sheetName: labels.overallSheet,
    reportTitle: labels.overallTitle,
    partialNote: ranking.status === "FINAL" ? null : labels.overallPartial,
    rows,
  };
}
