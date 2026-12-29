import { getTranslations } from "next-intl/server";
import { OfficialDwzReport } from "@/components/reports/official-dwz-report";
import { loadOfficialDwzEvaluation } from "@/lib/dwz/official/load";
import type { OfficialDwzAlgorithm } from "@/lib/dwz/official/evaluate-tournament";
import type { ReportTournamentInfo } from "@/lib/reports/types";

/**
 * The DWZ engine test (src/lib/dwz/official/), experimental and unverified:
 * SUPER_ADMIN only (database role). Any other viewer — a direct URL included —
 * gets a refusal and nothing is loaded.
 */
export async function OfficialDwzView({
  tournament,
  tournamentId,
  viewerIsSuperAdmin,
  algorithm,
}: {
  tournament: ReportTournamentInfo;
  tournamentId: string;
  viewerIsSuperAdmin: boolean;
  algorithm: OfficialDwzAlgorithm;
}) {
  if (!viewerIsSuperAdmin) {
    const t = await getTranslations("reports");
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        {t("officialDwzSuperAdminOnly")}
      </p>
    );
  }
  const evaluation = await loadOfficialDwzEvaluation(tournamentId, algorithm);
  if (!evaluation) return null;
  return <OfficialDwzReport tournament={tournament} evaluation={evaluation} />;
}
