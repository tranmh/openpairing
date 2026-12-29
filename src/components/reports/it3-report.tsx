import { ReportHeader } from "./report-header";
import type { TournamentStatistics } from "@/lib/reports/statistics";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";
import { useTranslations } from "next-intl";
import { formatDateShortMonth } from "@/lib/date-format";

interface IT3ReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
    federation: string | null;
    timeControl: string | null;
    timeControlType: string | null;
    rounds: number;
    chiefArbiter: string | null;
    chiefArbiterFideId: string | null;
    deputyChiefArbiter: string | null;
    arbiters: string | null;
  };
  stats: TournamentStatistics;
  normAchievers: PlayerNormEligibility[];
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <h3 className="text-base font-semibold mb-3 border-b pb-1">{title}</h3>
      {children}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex text-sm py-1">
      <span className="w-48 shrink-0 font-medium">{label}</span>
      <span>{value ?? "—"}</span>
    </div>
  );
}

export function IT3Report({
  tournament,
  stats,
  normAchievers,
}: IT3ReportProps) {
  const t = useTranslations("it3");
  const tr = useTranslations("reports");
  const ts = useTranslations("statistics");
  const ttc = useTranslations("timeControlType");
  const ttt = useTranslations("tournamentType");
  const dateFromStr = tournament.dateFrom
    ? formatDateShortMonth(tournament.dateFrom)
    : null;
  const dateToStr = tournament.dateTo ? formatDateShortMonth(tournament.dateTo) : null;

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={tr("it3Report")}
      />

      {/* A. Tournament Information */}
      <Section title="A. Tournament Information">
        <Field label={t("tournamentName")} value={tournament.name} />
        <Field label={t("dateFrom")} value={dateFromStr} />
        <Field label={t("dateTo")} value={dateToStr} />
        <Field label={t("location")} value={tournament.location} />
        <Field label={t("federation")} value={tournament.federation} />
        <Field label={t("timeControl")} value={tournament.timeControl} />
        <Field
          label={t("category")}
          value={
            tournament.timeControlType
              ? ttc(tournament.timeControlType)
              : null
          }
        />
        <Field
          label={t("tournamentSystem")}
          value={ttt(tournament.type)}
        />
        <Field label={t("numberOfRounds")} value={String(tournament.rounds)} />
      </Section>

      {/* B. Officials */}
      <Section title="B. Officials">
        <Field
          label={t("chiefArbiter")}
          value={
            tournament.chiefArbiter
              ? tournament.chiefArbiterFideId
                ? `${tournament.chiefArbiter} (${tournament.chiefArbiterFideId})`
                : tournament.chiefArbiter
              : null
          }
        />
        <Field
          label={t("deputyChiefArbiter")}
          value={tournament.deputyChiefArbiter}
        />
        <Field label={t("otherArbiters")} value={tournament.arbiters} />
      </Section>

      {/* C. Participants */}
      <Section title="C. Participants">
        <Field
          label={t("totalPlayers")}
          value={String(stats.playerCounts.total)}
        />
        <Field
          label={ts("fideRated")}
          value={String(stats.playerCounts.ratedFide)}
        />
        <Field
          label={t("unrated")}
          value={String(stats.playerCounts.unrated)}
        />
        <Field label={t("titled")} value={String(stats.playerCounts.titled)} />
        <Field
          label={t("averageFideRating")}
          value={
            stats.ratingStats.fide
              ? String(stats.ratingStats.fide.average)
              : "—"
          }
        />
        <Field
          label={t("highestRated")}
          value={
            stats.ratingStats.fide ? String(stats.ratingStats.fide.max) : "—"
          }
        />
        <Field
          label={t("lowestRated")}
          value={
            stats.ratingStats.fide ? String(stats.ratingStats.fide.min) : "—"
          }
        />
      </Section>

      {/* D. Norm Achievements */}
      <Section title="D. Norm Achievements">
        {normAchievers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No norms achieved</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">Name</th>
                  <th className="px-3 py-2 text-right font-medium w-16">
                    Rating
                  </th>
                  <th className="px-3 py-2 text-right font-medium w-16">
                    Perf
                  </th>
                  <th className="px-3 py-2 text-left font-medium w-24">
                    Norm
                  </th>
                </tr>
              </thead>
              <tbody>
                {normAchievers.map((p) => {
                  const achievedNorms = p.norms
                    .filter((n) => n.achieved)
                    .map((n) => n.normType)
                    .join(", ");
                  const perfRating =
                    p.norms.length > 0 ? p.norms[0].performanceRating : 0;

                  return (
                    <tr key={p.playerId} className="border-b">
                      <td className="px-3 py-2">{p.playerName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.fideRating}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {perfRating}
                      </td>
                      <td className="px-3 py-2">{achievedNorms}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* E. Irregularities & Notes */}
      <Section title="E. Irregularities & Notes">
        <div className="border rounded-md min-h-[120px] p-3 text-sm text-muted-foreground">
          <p className="italic print:hidden">
            Space for arbiter notes (visible on printed copy)
          </p>
        </div>
      </Section>

      {/* F. Certification */}
      <Section title="F. Certification">
        <div className="mt-8 space-y-8">
          <div className="flex items-end gap-4">
            <span className="text-sm font-medium w-48 shrink-0">
              Chief Arbiter Signature
            </span>
            <div className="flex-1 border-b border-foreground" />
          </div>
          <div className="flex items-end gap-4">
            <span className="text-sm font-medium w-48 shrink-0">Date</span>
            <div className="flex-1 border-b border-foreground" />
          </div>
        </div>
      </Section>
    </div>
  );
}
