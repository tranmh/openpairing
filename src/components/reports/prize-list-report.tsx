import { ReportHeader } from "./report-header";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { LeagueTableNote } from "@/lib/league/table-notes";
import { TranslatedLeagueTableNotes } from "@/components/league/translated-table-notes";

export interface PrizeListEntry {
  place: number;
  playerName: string;
  rating: number;
  /** Null for a place decided in a bracket (a pipeline's final ranking): printed as a dash. */
  score: number | null;
  amount: number;
  currency: string;
}

/** One category prize (D6.3); `playerName` null = not awarded. */
export interface PrizeListCategoryEntry {
  categoryId: string;
  categoryName: string;
  place: number;
  playerName: string | null;
  rank: number | null;
  rating: number;
  score: number | null;
  amount: number;
  currency: string;
}

/**
 * One group's preliminary ranking while a pipeline's current stage is grouped
 * (src/lib/reports/prize-list.ts): no prize is awarded from it.
 */
export interface PrizeListGroupRanking {
  id: string;
  label: string;
  rows: { rank: number; name: string; rating: number; score: number }[];
}

interface PrizeListReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  entries: PrizeListEntry[];
  splitMethod: string;
  /**
   * Which ranking a pipeline's prizes follow (its final ranking, or —
   * preliminary — the current stage's table); none for a classic tournament.
   */
  note?: string | null;
  /** A grouped current stage: each group's ranking instead of the prizes. */
  groups?: PrizeListGroupRanking[];
  /** The category prizes (D6.3); empty or absent = none configured. */
  categoryEntries?: PrizeListCategoryEntry[];
  /** Category prizes are configured but none is awarded (team ranking, groups). */
  categoryNotAwarded?: "team" | "grouped";
  /** `Tournament.prizeDoublePrizes`; printed only when category prizes exist. */
  doublePrizes?: string;
  /** `Tournament.prizeRounding`; WHOLE is printed. */
  rounding?: string;
  /** A league division's footnotes: the ranking's deductions (Phase 2b review finding 12). */
  leagueNotes?: readonly LeagueTableNote[];
}

export function PrizeListReport({
  tournament,
  entries,
  splitMethod,
  note,
  groups,
  categoryEntries = [],
  categoryNotAwarded,
  doublePrizes,
  rounding,
  leagueNotes,
}: PrizeListReportProps) {
  const t = useTranslations("prizeListReport");
  const tr = useTranslations("reports");
  const tc = useTranslations("columnDefaults");
  const format = useFormat();
  const methodLabel = splitMethod === "HORT" ? t("hortSystem") : splitMethod === "NO_SPLIT" ? t("noSplit") : t("equalSplit");
  const hasCategoryPrizes = categoryEntries.length > 0 || categoryNotAwarded !== undefined;
  const showPlaceList = entries.length > 0 || !hasCategoryPrizes;

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={tr("prizeList")}
      />

      {note && (
        <p role="note" className="text-sm mb-2 rounded-md border px-3 py-2" data-testid="prize-list-basis">
          {note}
        </p>
      )}

      <div className="mb-4 space-y-1 text-sm text-muted-foreground">
        <p>{t("distributionMethod", { method: methodLabel })}</p>
        {rounding === "WHOLE" && <p>{t("roundingWhole")}</p>}
        {hasCategoryPrizes && <p>{doublePrizes === "ALLOWED" ? t("doublePrizesAllowed") : t("doublePrizesNone")}</p>}
      </div>

      {groups && groups.length > 0 ? (
        groups.map((group) => {
          const headingId = `prize-list-group-${group.id}`;
          return (
            <section
              key={group.id}
              data-testid="prize-list-group"
              className="mb-4"
            >
              <h3 id={headingId} className="text-sm font-semibold mb-1" style={{ breakAfter: "avoid" }}>
                {group.label}
              </h3>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm" aria-labelledby={headingId}>
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-start font-medium w-16">{tc("rank")}</th>
                      <th className="px-3 py-2 text-start font-medium">{tc("name")}</th>
                      <th className="px-3 py-2 text-end font-medium w-16">{tc("rating")}</th>
                      <th className="px-3 py-2 text-end font-medium w-16">{tc("score")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.rows.map((row, idx) => (
                      <tr key={idx} className="border-b">
                        <td className="px-3 py-2 tabular-nums">{row.rank}</td>
                        <td className="px-3 py-2">{row.name}</td>
                        <td className="px-3 py-2 text-end tabular-nums">{row.rating || "\u2014"}</td>
                        <td className="px-3 py-2 text-end tabular-nums">{format.score(row.score)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })
      ) : !showPlaceList ? null : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noPrizes")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-start font-medium w-16">{t("place")}</th>
                <th className="px-3 py-2 text-start font-medium">{tc("name")}</th>
                <th className="px-3 py-2 text-end font-medium w-16">{tc("rating")}</th>
                <th className="px-3 py-2 text-end font-medium w-16">{tc("score")}</th>
                <th className="px-3 py-2 text-end font-medium w-24">{t("prize")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => (
                <tr key={idx} className="border-b">
                  <td className="px-3 py-2 tabular-nums">{entry.place}</td>
                  <td className="px-3 py-2">{entry.playerName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{entry.rating || "\u2014"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{entry.score === null ? "—" : format.score(entry.score)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    {format.number(entry.amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {entry.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasCategoryPrizes && (
        <section data-testid="prize-list-categories" className="mt-6">
          <h3 id="prize-list-categories" className="text-sm font-semibold mb-1" style={{ breakAfter: "avoid" }}>
            {t("categoryPrizes")}
          </h3>
          {categoryNotAwarded ? (
            <p role="note" className="text-sm text-muted-foreground">
              {t(categoryNotAwarded === "team" ? "categoryNotAwardedTeam" : "categoryNotAwardedGrouped")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm" aria-labelledby="prize-list-categories">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-start font-medium">{t("category")}</th>
                    <th className="px-3 py-2 text-start font-medium w-16">{t("categoryPlace")}</th>
                    <th className="px-3 py-2 text-start font-medium">{tc("name")}</th>
                    <th className="px-3 py-2 text-end font-medium w-16">{tc("rank")}</th>
                    <th className="px-3 py-2 text-end font-medium w-16">{tc("rating")}</th>
                    <th className="px-3 py-2 text-end font-medium w-16">{tc("score")}</th>
                    <th className="px-3 py-2 text-end font-medium w-24">{t("prize")}</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryEntries.map((entry) => (
                    <tr key={`${entry.categoryId}-${entry.place}`} className="border-b">
                      <td className="px-3 py-2">{entry.categoryName}</td>
                      <td className="px-3 py-2 tabular-nums">{entry.place}</td>
                      {entry.playerName === null ? (
                        <td className="px-3 py-2 text-muted-foreground" colSpan={4}>
                          {t("categoryUnawarded")}
                        </td>
                      ) : (
                        <>
                          <td className="px-3 py-2">{entry.playerName}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{entry.rank}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{entry.rating || "\u2014"}</td>
                          <td className="px-3 py-2 text-end tabular-nums">
                            {entry.score === null ? "—" : format.score(entry.score)}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2 text-end tabular-nums font-medium">
                        {format.number(entry.amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {entry.currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <TranslatedLeagueTableNotes notes={leagueNotes} />
    </div>
  );
}
