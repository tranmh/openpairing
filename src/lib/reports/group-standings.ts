/**
 * One group's table of a grouped stage (open issues A12; final review,
 * finding 2), as of `round`: a WAM stage's groups are ranked by the WAM group
 * tables (`calculateWamStandings`, the tables the dashboard, the public pages,
 * the kiosk and the stage engine show), a grouped round robin's by the score
 * calculator scoped to the group. Shared by the reports, the prize list and
 * the kiosk crosstable. Individual tables only: a team stage cannot be a WAM.
 */
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { isSystem } from "@/lib/tournament-types";
import type { StandingsResult, StandingsScope } from "@/lib/tiebreak/types";

export async function loadGroupStandings(
  tournamentId: string,
  system: string,
  group: { label: string; scope: StandingsScope },
  round: number | undefined,
): Promise<StandingsResult> {
  if (isSystem(system, "WAM")) {
    const { groups } = await calculateWamStandings(
      tournamentId,
      round === undefined ? {} : { upToRound: round },
    );
    // A label the WAM tables do not know (its players' groups changed since
    // the scopes were read) is an empty table, the WAM tables' preview order.
    return (
      groups.find((g) => g.groupName === group.label)?.standings ?? {
        rows: [],
        tiebreakColumns: [],
        ratingPreviewOrder: "DWZ_FIRST",
      }
    );
  }
  return loadScoreStandings(tournamentId, false, round, group.scope);
}
