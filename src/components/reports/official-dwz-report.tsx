import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { ReportHeader } from "./report-header";
import {
  OFFICIAL_FIRST_RATING_MIN_GAMES,
  type OfficialDwzEvaluation,
  type OfficialDwzRow,
} from "@/lib/dwz/official/evaluate-tournament";

/**
 * The DWZ engine test of a tournament (src/lib/dwz/official/), for super
 * admins: the legacy engine's port, unverified against the DSB's evaluation,
 * with the DWZ preview's result beside each row for comparison. Read-only:
 * nothing is saved, and the preview the player pages show is unchanged. The
 * banner is mandatory (experimental, unverified, approximated table; the
 * binding evaluation is the DSB's).
 *
 * Fixed layout — not column-customizable: the columns are the comparison.
 */
interface OfficialDwzReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  evaluation: OfficialDwzEvaluation;
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function OfficialDwzReport({ tournament, evaluation }: OfficialDwzReportProps) {
  const t = useTranslations("reports");
  const format = useFormat();
  const algorithmLabel =
    evaluation.algorithm === "aljechin"
      ? t("officialDwzAlgorithmAljechin")
      : t("officialDwzAlgorithmBotwinnik");

  const oldDwz = (row: OfficialDwzRow) =>
    row.oldRating > 0
      ? row.oldIndex != null
        ? `${row.oldRating}-${row.oldIndex}`
        : String(row.oldRating)
      : t("officialDwzUnrated");

  const note = (row: OfficialDwzRow) =>
    [
      row.reason === "unratedNoFirstRating"
        ? t("officialDwzReasonUnratedNoFirstRating", {
            min: OFFICIAL_FIRST_RATING_MIN_GAMES[evaluation.algorithm],
          })
        : row.reason === "noRatedOpponent"
          ? t("officialDwzReasonNoRatedOpponent")
          : null,
      row.birthDateMissing ? t("officialDwzBirthDateMissing") : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("officialDwz")}
      />

      {/* Printed too: the numbers must never leave without it. */}
      <div
        role="note"
        className="mb-4 rounded-md border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <p className="font-medium">{t("officialDwzBanner")}</p>
        <p className="mt-1">{t("officialDwzReadOnly")}</p>
      </div>

      <p className="text-sm text-muted-foreground mb-4">
        {t("officialDwzAlgorithm")}: <span className="font-medium">{algorithmLabel}</span>
      </p>

      {evaluation.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("officialDwzEmpty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-start font-medium w-10">#</th>
                <th className="px-3 py-2 text-start font-medium">{t("officialDwzColPlayer")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColOld")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColGames")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColPoints")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColExpected")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColPerformance")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColNew")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColChange")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("officialDwzColPreview")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("officialDwzColNote")}</th>
              </tr>
            </thead>
            <tbody>
              {evaluation.rows.map((row, i) => (
                <tr key={row.playerId} className="border-b">
                  <td className="px-3 py-1.5 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-1.5">{row.name}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{oldDwz(row)}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{row.games}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{format.score(row.points)}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">
                    {row.expected === null ? "—" : format.tiebreak(row.expected)}
                  </td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{row.performance ?? "—"}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums font-medium">
                    {row.newRating ?? "—"}
                  </td>
                  <td className="px-3 py-1.5 text-end tabular-nums">
                    {row.newRating !== null && row.oldRating > 0
                      ? signed(row.newRating - row.oldRating)
                      : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-end tabular-nums">
                    {row.previewNewRating ?? "—"}
                  </td>
                  <td className="px-3 py-1.5 text-muted-foreground">{note(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
