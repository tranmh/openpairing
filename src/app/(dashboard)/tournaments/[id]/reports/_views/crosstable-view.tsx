import {
  crosstableReportRows,
  loadCrosstableRounds,
  loadTeamCrosstableRounds,
  teamCrosstableReportRows,
} from "@/lib/reports/crosstable-rounds";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { rankStandingsByBracket } from "@/lib/standings/bracket-ranks";
import { isBracketSystem, isSystem } from "@/lib/tournament-types";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import { CrosstableReport } from "@/components/reports/crosstable-report";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import {
  loadReportScoreStages,
  needsStageScopes,
  reportHeaderForGroup,
  reportHeaderForStage,
  type ReportScoreStage,
  type ReportStageGroup,
  type ReportStageRound,
} from "@/lib/reports/stage-scopes";
import { loadGroupStandings } from "@/lib/reports/group-standings";
import { loadLeagueTableNotes } from "@/lib/league/penalties";
import type { ZoneSlots } from "@/lib/league/zones";
import { reportTableZones } from "@/lib/league/report-zones";

/**
 * Crosstable of the whole tournament. A multi-stage pipeline (e.g. a knockout
 * stage a mid-event conversion appended, docs/plans/arbiter-flexibility.md
 * Phase 3) prints one crosstable per score stage, scoped like the public
 * crosstable page — the bracket's games never fold into the qualifier's matrix
 * (`src/lib/reports/stage-scopes.ts`). A grouped stage prints one crosstable
 * per group (open issues A12).
 */
export async function CrosstableView({
  tournament,
  tournamentId,
  isTeam,
  rounds,
  league,
  group = null,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  isTeam: boolean;
  /** The tournament's rounds (stage membership decides the scoping). */
  rounds: readonly ReportStageRound[];
  /** Team leagues: the division's zone slots (the tournament row; `reportTableZones`). */
  league?: ZoneSlots;
  /** Only this group of a WAM (its label). */
  group?: string | null;
}) {
  // Before round 1 (no stage yet): a WAM's groups, a table each with empty fields.
  if (isSystem(tournament.type, "WAM") && rounds.every((round) => !round.stageId)) {
    const groups = await loadWamGroupScopes(tournamentId, null);
    if (groups) {
      const stage: ReportScoreStage = { id: "", index: 0, name: "", pairingSystem: "WAM", lastRound: Math.max(0, ...rounds.map((r) => r.roundNumber)), scope: undefined, groups: group ? groups.filter((g) => g.label === group) : groups, implicit: true };
      return <PipelineCrosstables tournament={tournament} tournamentId={tournamentId} isTeam={false} stages={[stage]} />;
    }
  }
  if (needsStageScopes(tournament.type, rounds)) {
    const stages = await loadReportScoreStages(tournamentId, rounds, tournament.type, { unplayed: true });
    if (stages) {
      return (
        <PipelineCrosstables
          tournament={tournament}
          tournamentId={tournamentId}
          isTeam={isTeam}
          stages={group ? stages.map((s) => ({ ...s, groups: s.groups?.filter((g) => g.label === group) ?? null })) : stages}
        />
      );
    }
  }

  // A knockout's rows are ranked by its bracket (F-B6), like its standings;
  // only a bracket awaits the ranking (a score system renders as before).
  if (isTeam) {
    // All completed rounds; the standings call takes no round.
    const teamScoreStandings = await loadScoreStandings(tournamentId, true);
    const teamStandings = isBracketSystem(tournament.type)
      ? await rankStandingsByBracket(teamScoreStandings, tournamentId, tournament.type)
      : teamScoreStandings;
    const teamRounds = await loadTeamCrosstableRounds(tournamentId, { type: tournament.type });
    return (
      <CrosstableReport
        tournament={tournament}
        rows={[]}
        teamRows={teamCrosstableReportRows(teamStandings.rows, teamRounds)}
        isTeam={true}
        teamNotes={await loadLeagueTableNotes(tournamentId, teamStandings.rows, undefined, undefined, teamScoreStandings.reportCounts)}
        zones={reportTableZones(teamStandings.rows, league, { type: tournament.type, multiStage: false, bracketRanked: isBracketSystem(tournament.type) })}
      />
    );
  }

  const scoreStandings = await loadScoreStandings(tournamentId, false);
  const standings = isBracketSystem(tournament.type)
    ? await rankStandingsByBracket(scoreStandings, tournamentId, tournament.type)
    : scoreStandings;
  const roundData = await loadCrosstableRounds(tournamentId);
  return (
    <CrosstableReport
      tournament={tournament}
      rows={crosstableReportRows(standings.rows, roundData)}
      teamRows={[]}
      isTeam={false}
    />
  );
}

function PipelineCrosstables({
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
    return <CrosstableReport tournament={tournament} rows={[]} teamRows={[]} isTeam={isTeam} />;
  }
  return (
    <>
      {stages.flatMap((stage) =>
        stage.groups
          ? stage.groups.map((group) => (
              <StageCrosstable
                key={`${stage.id}:${group.id}`}
                tournament={reportHeaderForGroup(tournament, stage, group)}
                tournamentId={tournamentId}
                isTeam={isTeam}
                stage={{ ...stage, scope: group.scope }}
                group={group}
              />
            ))
          : [
              <StageCrosstable
                key={stage.id}
                tournament={reportHeaderForStage(tournament, stage)}
                tournamentId={tournamentId}
                isTeam={isTeam}
                stage={stage}
              />,
            ],
      )}
    </>
  );
}

/** One score stage (or one group of it): its completed rounds up to its last, its roster past index 0 (its group's). */
async function StageCrosstable({
  tournament,
  tournamentId,
  isTeam,
  stage,
  group,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  isTeam: boolean;
  stage: ReportScoreStage;
  /** One group of a grouped stage: its table (a WAM stage's: the WAM group table). */
  group?: ReportStageGroup;
}) {
  const roundOptions = { upToRound: stage.lastRound, stageId: stage.id };
  if (isTeam) {
    const teamStandings = await loadScoreStandings(tournamentId, true, stage.lastRound, stage.scope);
    const teamRounds = await loadTeamCrosstableRounds(tournamentId, roundOptions);
    return (
      <CrosstableReport
        tournament={tournament}
        rows={[]}
        teamRows={teamCrosstableReportRows(teamStandings.rows, teamRounds)}
        isTeam={true}
        teamNotes={await loadLeagueTableNotes(tournamentId, teamStandings.rows, stage.lastRound, undefined, teamStandings.reportCounts)}
      />
    );
  }
  const standings = group
    ? await loadGroupStandings(tournamentId, stage.pairingSystem, group, stage.lastRound)
    : await loadScoreStandings(tournamentId, false, stage.lastRound, stage.scope);
  const roundData = await loadCrosstableRounds(tournamentId, roundOptions);
  return (
    <CrosstableReport
      tournament={tournament}
      rows={crosstableReportRows(standings.rows, roundData)}
      teamRows={[]}
      isTeam={false}
    />
  );
}
