import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadGroupStandings } from "@/lib/reports/group-standings";
import { rankStandingsByBracket } from "@/lib/standings/bracket-ranks";
import { isBracketSystem } from "@/lib/tournament-types";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import { Standings2ColReport } from "@/components/reports/standings-2col-report";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import type { ZoneSlots } from "@/lib/league/zones";
import { reportTableZones } from "@/lib/league/report-zones";
import {
  loadReportFirstStage,
  needsStageScopes,
  reportHeaderForGroup,
  reportHeaderForStage,
  type ReportStageRound,
} from "@/lib/reports/stage-scopes";

export async function Standings2ColView({
  tournament,
  tournamentId,
  selectedRound,
  isTeam,
  columns,
  rounds,
  league,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  selectedRound: number;
  isTeam: boolean;
  columns?: LayoutColumn[] | null;
  /** The tournament's rounds: a pipeline prints its first stage's table. */
  rounds: readonly ReportStageRound[];
  /** Team leagues: the division's zone slots (the tournament row; `reportTableZones`). */
  league?: ZoneSlots;
}) {
  // A pipeline: the first stage's table as of its last completed round
  // (src/lib/reports/stage-scopes.ts), like the dashboard standings page.
  // A classic tournament renders without an extra await (same order as
  // before). Score table up to that round; a knockout (a bracket first stage)
  // ranks its rows by the bracket (F-B6). The Excel export loads the same.
  // A grouped first stage prints one table per group (open issues A12), each
  // scoped to its group's entrants, like the stage workbook's grouped sheet;
  // a WAM stage's groups are its WAM group tables (final review, finding 2).
  const firstStage = needsStageScopes(tournament.type, rounds)
    ? await loadReportFirstStage(tournamentId, rounds, tournament.type)
    : null;
  const round = firstStage ? Math.min(selectedRound, firstStage.lastRound) : selectedRound;
  if (firstStage?.groups) {
    const stage = firstStage;
    const tables = await Promise.all(
      firstStage.groups.map(async (group) => ({
        group,
        standings: isTeam ? null : await loadGroupStandings(tournamentId, stage.pairingSystem, group, round),
        teamStandings: isTeam ? await loadScoreStandings(tournamentId, true, round, group.scope) : null,
      })),
    );
    return (
      <>
        {tables.map(({ group, standings, teamStandings }) => (
          <Standings2ColReport
            key={group.id}
            tournament={reportHeaderForGroup(tournament, stage, group)}
            roundNumber={round}
            standings={standings}
            teamStandings={teamStandings}
            isTeam={isTeam}
            columns={columns}
          />
        ))}
      </>
    );
  }
  const header = firstStage ? reportHeaderForStage(tournament, firstStage) : tournament;
  // Only a bracket awaits the ranking: a score system renders in the same
  // order as before.
  const system = firstStage?.pairingSystem ?? tournament.type;
  const bracket = isBracketSystem(system) ? { stageId: firstStage?.id, upToRound: round } : null;
  const scoreStandings = isTeam ? null : await loadScoreStandings(tournamentId, false, round);
  const standings =
    scoreStandings && bracket ? await rankStandingsByBracket(scoreStandings, tournamentId, system, bracket) : scoreStandings;
  const teamScoreStandings = isTeam ? await loadScoreStandings(tournamentId, true, round) : null;
  const teamStandings =
    teamScoreStandings && bracket
      ? await rankStandingsByBracket(teamScoreStandings, tournamentId, system, bracket)
      : teamScoreStandings;

  return (
    <Standings2ColReport
      tournament={header}
      roundNumber={round}
      standings={standings}
      teamStandings={teamStandings}
      isTeam={isTeam}
      columns={columns}
      zones={
        teamStandings
          ? reportTableZones(teamStandings.rows, league, { type: system, multiStage: firstStage !== null, bracketRanked: bracket !== null })
          : undefined
      }
    />
  );
}
