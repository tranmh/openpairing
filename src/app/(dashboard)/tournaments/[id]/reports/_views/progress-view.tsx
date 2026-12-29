import { ProgressReport } from "@/components/reports/progress-report";
import {
  loadProgressTable,
  loadTeamProgressTable,
} from "@/lib/reports/progress-data";
import { loadKnockoutProgressTable } from "@/lib/reports/knockout-progress-data";
import { isBracketSystem, isKnockoutTournament, isTeamSystem } from "@/lib/tournament-types";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import {
  loadReportProgressStages,
  needsStageScopes,
  reportHeaderForGroup,
  reportHeaderForStage,
  type ReportScoreStage,
  type ReportStageRound,
} from "@/lib/reports/stage-scopes";

/**
 * Progress table (Fortschrittstabelle). Same scope as the crosstable view: all
 * completed rounds of the whole tournament — or, for a multi-stage pipeline,
 * one table per stage (`src/lib/reports/stage-scopes.ts`), so the games of a
 * knockout stage a mid-event conversion appended never fold into the
 * qualifier's table. A knockout (KNOCKOUT, KNOCKOUT_TEAM) and a bracket stage
 * of a pipeline get the bracket's table: bracket round by bracket round, rows
 * by the bracket ranking (F-C3, `src/lib/reports/knockout-progress.ts`). A
 * grouped stage prints one progress table per group (open issues A12).
 */
export async function ProgressView({
  tournament,
  tournamentId,
  isTeam,
  rounds,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  isTeam: boolean;
  /** The tournament's rounds (stage membership decides the scoping). */
  rounds: readonly ReportStageRound[];
}) {
  if (needsStageScopes(tournament.type, rounds)) {
    const stages = await loadReportProgressStages(tournamentId, rounds, tournament.type);
    if (stages) {
      return (
        <PipelineProgress
          tournament={tournament}
          tournamentId={tournamentId}
          isTeam={isTeam}
          stages={stages}
        />
      );
    }
  }
  if (isKnockoutTournament(tournament.type)) {
    return (
      <ProgressReport
        tournament={tournament}
        table={null}
        teamTable={null}
        isTeam={isTeam}
        knockoutTable={await loadKnockoutProgressTable(tournamentId, tournament.type)}
      />
    );
  }
  const table = isTeam ? null : await loadProgressTable(tournamentId);
  const teamTable = isTeam ? await loadTeamProgressTable(tournamentId) : null;
  return (
    <ProgressReport
      tournament={tournament}
      table={table}
      teamTable={teamTable}
      isTeam={isTeam}
    />
  );
}

/**
 * One progress table per stage: a score stage scoped like its crosstable (one
 * per group of a grouped stage), a bracket stage its bracket's.
 */
async function PipelineProgress({
  tournament,
  tournamentId,
  isTeam,
  stages,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  isTeam: boolean;
  stages: readonly ReportScoreStage[];
}) {
  if (stages.length === 0) {
    return <ProgressReport tournament={tournament} table={null} teamTable={null} isTeam={isTeam} />;
  }
  const parts = stages.flatMap((stage) =>
    stage.groups
      ? stage.groups.map((group) => ({
          key: `${stage.id}:${group.id}`,
          stage: { ...stage, scope: group.scope },
          header: reportHeaderForGroup(tournament, stage, group),
        }))
      : [{ key: stage.id, stage, header: reportHeaderForStage(tournament, stage) }],
  );
  const tables = await Promise.all(
    parts.map(async ({ key, stage, header }) => {
      if (isBracketSystem(stage.pairingSystem)) {
        const knockoutTable = await loadKnockoutProgressTable(tournamentId, stage.pairingSystem, {
          stageId: stage.id,
          upToRound: stage.lastRound,
        });
        return { key, header, team: isTeamSystem(stage.pairingSystem), table: null, teamTable: null, knockoutTable };
      }
      const opts = { upToRound: stage.lastRound, scope: stage.scope };
      return {
        key,
        header,
        team: isTeam,
        table: isTeam ? null : await loadProgressTable(tournamentId, opts),
        teamTable: isTeam ? await loadTeamProgressTable(tournamentId, opts) : null,
        knockoutTable: undefined,
      };
    }),
  );
  return (
    <>
      {tables.map(({ key, header, team, table, teamTable, knockoutTable }) => (
        <ProgressReport
          key={key}
          tournament={header}
          table={table}
          teamTable={teamTable}
          isTeam={team}
          knockoutTable={knockoutTable}
        />
      ))}
    </>
  );
}
