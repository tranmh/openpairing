import { ReportHeader } from "./report-header";
import { buildStatistics, type StatisticsPlayer } from "@/lib/reports/statistics";
import { useTranslations } from "next-intl";

interface StatisticsReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  players: StatisticsPlayer[];
}

function RatingStatsTable({
  label,
  stats,
  t,
}: {
  label: string;
  stats: { min: number; max: number; average: number; median: number };
  t: (key: string) => string;
}) {
  return (
    <div>
      <h3 className="text-base font-semibold mb-2">{label}</h3>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">{t("stat")}</th>
              <th className="px-3 py-2 text-right font-medium w-20">{t("value")}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <td className="px-3 py-2">{t("minimum")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{stats.min}</td>
            </tr>
            <tr className="border-b">
              <td className="px-3 py-2">{t("maximum")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{stats.max}</td>
            </tr>
            <tr className="border-b">
              <td className="px-3 py-2">{t("average")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{stats.average}</td>
            </tr>
            <tr>
              <td className="px-3 py-2">{t("median")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{stats.median}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StatisticsReport({ tournament, players }: StatisticsReportProps) {
  const t = useTranslations("statistics");
  const tc = useTranslations("common");
  const stats = buildStatistics(players);

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("tournamentStatistics")}
      />

      {/* Player Counts */}
      <div className="mb-6">
        <h3 className="text-base font-semibold mb-2">{t("playerCounts")}</h3>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium">{t("category")}</th>
                <th className="px-3 py-2 text-right font-medium w-20">{t("count")}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="px-3 py-2">{t("totalPlayers")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.total}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("activePlayers")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.active}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("titledPlayers")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.titled}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("fideRated")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.ratedFide}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("nationallyRated")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.ratedNational}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("unrated")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.unrated}</td>
              </tr>
              <tr className="border-b">
                <td className="px-3 py-2">{t("maleCount")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.male}</td>
              </tr>
              <tr>
                <td className="px-3 py-2">{t("femaleCount")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stats.playerCounts.female}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Rating Stats */}
      <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
        {stats.ratingStats.fide && (
          <RatingStatsTable label={t("fideRating")} stats={stats.ratingStats.fide} t={t} />
        )}
        {stats.ratingStats.national && (
          <RatingStatsTable label={t("nationalRating")} stats={stats.ratingStats.national} t={t} />
        )}
      </div>

      {/* Rating Distribution */}
      {stats.ratingDistribution.length > 0 && (
        <div className="mb-6">
          <h3 className="text-base font-semibold mb-2">{t("ratingDistribution")}</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">{t("range")}</th>
                  <th className="px-3 py-2 text-right font-medium w-20">{t("count")}</th>
                </tr>
              </thead>
              <tbody>
                {stats.ratingDistribution.map((d, i) => (
                  <tr
                    key={d.bucket}
                    className={i < stats.ratingDistribution.length - 1 ? "border-b" : ""}
                  >
                    <td className="px-3 py-2">{d.bucket}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Federation Breakdown */}
      {stats.federationBreakdown.length > 0 && (
        <div className="mb-6">
          <h3 className="text-base font-semibold mb-2">{t("federationBreakdown")}</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">{tc("federation")}</th>
                  <th className="px-3 py-2 text-right font-medium w-20">{t("count")}</th>
                </tr>
              </thead>
              <tbody>
                {stats.federationBreakdown.map((f, i) => (
                  <tr
                    key={f.federation}
                    className={i < stats.federationBreakdown.length - 1 ? "border-b" : ""}
                  >
                    <td className="px-3 py-2">{f.federation}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{f.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Title Distribution */}
      {stats.titleDistribution.length > 0 && (
        <div className="mb-6">
          <h3 className="text-base font-semibold mb-2">{t("titleDistribution")}</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">{tc("title")}</th>
                  <th className="px-3 py-2 text-right font-medium w-20">{t("count")}</th>
                </tr>
              </thead>
              <tbody>
                {stats.titleDistribution.map((t, i) => (
                  <tr
                    key={t.title}
                    className={i < stats.titleDistribution.length - 1 ? "border-b" : ""}
                  >
                    <td className="px-3 py-2">{t.title}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
