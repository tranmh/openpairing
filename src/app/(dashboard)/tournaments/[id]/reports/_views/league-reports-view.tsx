import { getTranslations } from "next-intl/server";
import { LeagueTopScorersReport } from "@/components/reports/league-top-scorers-report";
import { LeagueTeamSeasonReport } from "@/components/reports/league-team-season-report";
import {
  isLeagueDivisionReport,
  loadLeagueTeamSeason,
  loadLeagueTopScorers,
} from "@/lib/reports/league-reports";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import type { ReportsTournament } from "./context";

/**
 * The league reports (team leagues, Phase 6). Offered for a division of a
 * league season only (`availability.ts`); a direct URL for any other
 * tournament gets the explanation and nothing is loaded.
 */
async function notALeagueDivision() {
  const t = await getTranslations("reports");
  return (
    <p role="note" className="text-sm text-muted-foreground">
      {t("leagueOnly")}
    </p>
  );
}

export async function LeagueTopScorersView({
  tournament,
  info,
}: {
  tournament: Pick<ReportsTournament, "id" | "type" | "event">;
  info: ReportTournamentInfo;
}) {
  if (!isLeagueDivisionReport(tournament)) return notALeagueDivision();
  return <LeagueTopScorersReport tournament={info} data={await loadLeagueTopScorers(tournament.id)} />;
}

export async function LeagueTeamSeasonView({
  tournament,
  info,
}: {
  tournament: Pick<ReportsTournament, "id" | "type" | "event">;
  info: ReportTournamentInfo;
}) {
  if (!isLeagueDivisionReport(tournament)) return notALeagueDivision();
  return <LeagueTeamSeasonReport tournament={info} data={await loadLeagueTeamSeason(tournament.id)} />;
}
