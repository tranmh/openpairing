import { getTranslations } from "next-intl/server";
import { ReportHeader } from "@/components/reports/report-header";
import { UpsetsTable } from "@/components/reports/upsets-table";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import { loadUpsets } from "@/lib/reports/upsets-load";

/** The biggest upsets, every format, every entered result. */
export async function UpsetsView({ tournamentId, info }: { tournamentId: string; info: ReportTournamentInfo }) {
  const [t, tk] = await Promise.all([getTranslations("upsets"), getTranslations("knockout")]);
  const upsets = await loadUpsets(tournamentId, tk);
  return (
    <div data-testid="upsets-report">
      <ReportHeader
        tournamentName={info.name}
        tournamentType={info.type}
        dateFrom={info.dateFrom}
        dateTo={info.dateTo}
        location={info.location}
        reportTitle={t("title")}
      />
      <UpsetsTable upsets={upsets} />
    </div>
  );
}
