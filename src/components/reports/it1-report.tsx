import { ReportHeader } from "./report-header";
import type { TitleCertificate } from "@/lib/fide/title-certificate";
import { formatScore } from "@/lib/reports/format";
import { useTranslations } from "next-intl";
import { formatDateShortMonth } from "@/lib/date-format";

interface IT1ReportProps {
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
  };
  certificates: TitleCertificate[];
}

// Not formatScore: renders 0.5 as "½" (src/lib/__tests__/score-equivalence.test.ts).
function formatGameScore(score: number): string {
  if (score === 0.5) return "½"; // ½
  return score % 1 === 0 ? String(score) : score.toFixed(1);
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex text-sm py-1">
      <span className="w-56 shrink-0 font-medium">{label}</span>
      <span>{value ?? "—"}</span>
    </div>
  );
}

export function IT1Report({ tournament, certificates }: IT1ReportProps) {
  const t = useTranslations("it1");
  const tr = useTranslations("reports");
  const ttt = useTranslations("tournamentType");

  if (certificates.length === 0) {
    return (
      <div>
        <ReportHeader
          tournamentName={tournament.name}
          tournamentType={tournament.type}
          dateFrom={tournament.dateFrom}
          dateTo={tournament.dateTo}
          location={tournament.location}
          reportTitle={tr("it1Report")}
        />
        <p className="text-sm text-muted-foreground">{t("noResults")}</p>
      </div>
    );
  }

  return (
    <div>
      {certificates.map((cert, idx) => (
        <div
          key={cert.playerId}
          style={idx > 0 ? { pageBreakBefore: "always" } : undefined}
        >
          <ReportHeader
            tournamentName={tournament.name}
            tournamentType={tournament.type}
            dateFrom={tournament.dateFrom}
            dateTo={tournament.dateTo}
            location={tournament.location}
            reportTitle={tr("it1Report")}
          />

          {/* Player */}
          <div className="mb-6">
            <h3 className="text-base font-semibold mb-3 border-b pb-1">
              {t("player")}
            </h3>
            <Field
              label={t("player")}
              value={cert.title ? `${cert.title} ${cert.playerName}` : cert.playerName}
            />
            <Field label={t("fideId")} value={cert.fideId} />
            <Field label={t("federation")} value={cert.federation} />
            <Field
              label={t("birthDate")}
              value={cert.birthDate ? formatDateShortMonth(cert.birthDate) : null}
            />
            <Field
              label={t("rating")}
              value={cert.rating ? String(cert.rating) : null}
            />
            <Field
              label={t("normAchieved")}
              value={cert.achievedNorms.map((n) => n.normType).join(", ")}
            />
          </div>

          {/* Tournament */}
          <div className="mb-6">
            <h3 className="text-base font-semibold mb-3 border-b pb-1">
              {t("tournamentDetails")}
            </h3>
            <Field label={t("federation")} value={tournament.federation} />
            <Field label={t("tournamentSystem")} value={ttt(tournament.type)} />
            <Field label={t("timeControl")} value={tournament.timeControl} />
            <Field
              label={t("numberOfRounds")}
              value={String(tournament.rounds)}
            />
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
          </div>

          {/* Games */}
          <div className="mb-6">
            <h3 className="text-base font-semibold mb-3 border-b pb-1">
              {t("games")}
            </h3>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium w-10">
                      {t("round")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("opponent")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium w-24">
                      {t("fideId")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium w-16">
                      {t("federation")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium w-14">
                      {t("title")}
                    </th>
                    <th className="px-3 py-2 text-right font-medium w-16">
                      {t("rating")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium w-16">
                      {t("color")}
                    </th>
                    <th className="px-3 py-2 text-center font-medium w-16">
                      {t("result")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cert.games.map((g) => (
                    <tr key={g.round} className="border-b">
                      <td className="px-3 py-2 tabular-nums">{g.round}</td>
                      <td className="px-3 py-2">{g.opponentName}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {g.opponentFideId ?? "—"}
                      </td>
                      <td className="px-3 py-2">
                        {g.opponentFederation ?? "—"}
                      </td>
                      <td className="px-3 py-2">
                        {g.opponentTitle ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {g.opponentRating || "—"}
                      </td>
                      <td className="px-3 py-2">
                        {g.color === "white" ? t("white") : t("black")}
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {formatGameScore(g.score)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Summary */}
          <div className="mb-6">
            <h3 className="text-base font-semibold mb-3 border-b pb-1">
              {t("summary")}
            </h3>
            <Field label={t("gamesPlayed")} value={String(cert.gameCount)} />
            <Field label={t("score")} value={formatScore(cert.score)} />
            <Field
              label={t("averageOpponentRating")}
              value={String(cert.averageOpponentRating)}
            />
            <Field
              label={t("performanceRating")}
              value={String(cert.performanceRating)}
            />
            {cert.achievedNorms.map((n) => (
              <Field
                key={n.normType}
                label={`${n.normType} ${t("norm")}`}
                value={`${n.performanceRating} (${t("required")} ${n.requiredPerformance})`}
              />
            ))}
          </div>

          {/* Certification */}
          <div className="mb-6">
            <h3 className="text-base font-semibold mb-3 border-b pb-1">
              {t("certification")}
            </h3>
            <div className="mt-8 space-y-8">
              <div className="flex items-end gap-4">
                <span className="text-sm font-medium w-56 shrink-0">
                  {t("chiefArbiterSignature")}
                </span>
                <div className="flex-1 border-b border-foreground" />
              </div>
              <div className="flex items-end gap-4">
                <span className="text-sm font-medium w-56 shrink-0">
                  {t("date")}
                </span>
                <div className="flex-1 border-b border-foreground" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
