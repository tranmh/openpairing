import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadGroupStandings } from "@/lib/reports/group-standings";
import { rankStandingsByBracket } from "@/lib/standings/bracket-ranks";
import { isBracketSystem } from "@/lib/tournament-types";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import { StandingsReport } from "@/components/reports/standings-report";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import {
  loadReportFirstStage,
  needsStageScopes,
  reportHeaderForGroup,
  reportHeaderForStage,
  type ReportStageRound,
} from "@/lib/reports/stage-scopes";
import type { ZoneSlots } from "@/lib/league/zones";
import { reportTableZones } from "@/lib/league/report-zones";
import { loadLeagueTableNotes } from "@/lib/league/penalties";

/** The division settings a league table reads (zones, withdrawn-last footnote). */
export interface StandingsLeagueSettings extends ZoneSlots {
  leagueWithdrawnLast?: boolean | null;
}

export async function StandingsView({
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
  /** Team leagues: the division's zone slots and withdrawn-last rule (the tournament row). */
  league?: StandingsLeagueSettings;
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
          <StandingsReport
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

  // Team leagues: a division's own table shows its zones (one predicate for
  // every table, `showsDivisionZones`: not a stage of a pipeline, not a
  // group, not bracket-ranked) and its footnotes — deductions, withdrawn
  // last, unconfirmed captain results (the director's view) — like the
  // dashboard standings and the Excel export. Nothing to show: no query.
  const zones = teamStandings
    ? reportTableZones(teamStandings.rows, league, { type: system, multiStage: firstStage !== null, bracketRanked: bracket !== null })
    : undefined;
  const teamNotes = teamStandings
    ? await loadLeagueTableNotes(
        tournamentId,
        teamStandings.rows,
        round,
        league?.leagueWithdrawnLast === true,
        teamStandings.reportCounts,
      )
    : undefined;

  return (
    <StandingsReport
      tournament={header}
      roundNumber={round}
      standings={standings}
      teamStandings={teamStandings}
      isTeam={isTeam}
      columns={columns}
      zones={zones}
      teamNotes={teamNotes && teamNotes.length > 0 ? teamNotes : undefined}
    />
  );
}
