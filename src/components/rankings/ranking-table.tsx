import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import type { RankedRow, RankingType } from "@/lib/rankings/ranking-query";
import {
  AGE_ADJUSTED_COLUMN,
  PERCENTILE_COLUMN,
  RATING_COLUMN,
} from "@/lib/rankings/ranking-query";
import { topSharePercent } from "@/lib/rankings/percentile";
import { formatAgeAdjusted } from "@/lib/rankings/age-adjusted";

/**
 * Server-rendered ranking table — the rows must be in the HTML (the preset
 * pages are SEO landings), so no client-side fetching here. The active rating
 * column is bolded; players link to their public profile when a profile key
 * can be derived (fide-… / dsb-…), clubs to the club directory page.
 */
export async function RankingTable({
  rows,
  type,
  showInactiveTag,
}: {
  rows: RankedRow[];
  type: RankingType;
  showInactiveTag: boolean;
}) {
  const t = await getTranslations("rankings");
  const activeColumn = RATING_COLUMN[type];

  const ratingCell = (row: RankedRow, column: (typeof RATING_COLUMN)[RankingType]) => (
    <td style={column === activeColumn ? tdNumStrong : tdNum}>
      {row[column] ?? "—"}
    </td>
  );

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thNum}>{t("colRank")}</th>
            <th style={th}>{t("colName")}</th>
            <th style={th}>{t("colClub")}</th>
            <th style={th}>{t("colRegion")}</th>
            <th style={thNum}>{t("colBirthYear")}</th>
            <th style={thNum}>DWZ</th>
            <th style={thNum}>Elo</th>
            <th style={thNum}>{t("colRapid")}</th>
            <th style={thNum}>{t("colBlitz")}</th>
            {/* Cohort differs per row (each player's own age bracket), so the
                column is deliberately non-monotonic down the list. */}
            <th style={thNum} title={t("percentileHint")}>
              {t("colPercentile")}
            </th>
            <th style={thNum} title={t("ageAdjustedHint")}>
              {t("colAgeAdjusted")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const profileKey = derivePlayerProfileKey({
              fideId: row.fideId,
              pkz: row.pkz,
              dwzIndex: row.dwzIndex,
            });
            return (
              <tr key={row.personKey}>
                <td style={tdNum}>{row.rank}</td>
                <td style={td}>
                  {row.title && (
                    <span style={{ fontWeight: 600, marginRight: 6 }}>
                      {row.title}
                    </span>
                  )}
                  {profileKey ? (
                    <Link href={`/public/players/${encodeURIComponent(profileKey)}`}>
                      {row.name}
                    </Link>
                  ) : (
                    row.name
                  )}
                  {showInactiveTag && !row.active && (
                    <span
                      style={{
                        marginLeft: 8,
                        fontSize: "0.8em",
                        color: "var(--bg-muted, #666)",
                        border: "1px solid var(--border, #ccc)",
                        borderRadius: 4,
                        padding: "0 4px",
                      }}
                    >
                      {t("inactiveTag")}
                    </span>
                  )}
                </td>
                <td style={td}>
                  {row.club ? (
                    row.clubSlug ? (
                      <Link href={`/public/clubs/${row.clubSlug}`}>{row.club}</Link>
                    ) : (
                      row.club
                    )
                  ) : (
                    "—"
                  )}
                </td>
                <td style={td}>
                  {[row.city, row.state].filter(Boolean).join(", ") ||
                    row.federation ||
                    "—"}
                </td>
                <td style={tdNum}>{row.birthYear ?? "—"}</td>
                {ratingCell(row, "dwz")}
                {ratingCell(row, "fideStd")}
                {ratingCell(row, "fideRapid")}
                {ratingCell(row, "fideBlitz")}
                <td style={tdNum}>
                  {row[PERCENTILE_COLUMN[type]] !== null
                    ? t("topShare", {
                        share: topSharePercent(row[PERCENTILE_COLUMN[type]]!),
                      })
                    : "—"}
                </td>
                <td style={tdNum}>
                  {formatAgeAdjusted(
                    row[AGE_ADJUSTED_COLUMN[type]] as number | null,
                  )}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td style={td} colSpan={11}>
                {t("noResults")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const th: React.CSSProperties = {
  textAlign: "left",
  padding: "8px",
  borderBottom: "1px solid var(--border, #ddd)",
};
const thNum: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = {
  padding: "8px",
  borderBottom: "1px solid var(--border, #eee)",
};
const tdNum: React.CSSProperties = { ...td, textAlign: "right" };
const tdNumStrong: React.CSSProperties = { ...tdNum, fontWeight: 700 };
