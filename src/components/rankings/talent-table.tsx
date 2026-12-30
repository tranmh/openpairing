import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import {
  RATING_COLUMN,
  type RankingType,
  type TalentWindow,
} from "@/lib/rankings/ranking-query";
import type { TalentRow } from "@/lib/rankings/talent-query";
import { topSharePercent } from "@/lib/rankings/percentile";

/**
 * Server-rendered talent-finder table: youth players ordered by their
 * Jahrgang-percentile gain over the selected window. Sibling of RankingTable —
 * same link/label conventions, but centered on the development column.
 */
export async function TalentTable({
  rows,
  type,
  window,
}: {
  rows: TalentRow[];
  type: RankingType;
  window: TalentWindow;
}) {
  const t = await getTranslations("talents");
  const tRankings = await getTranslations("rankings");
  const format = await getFormat();
  const ratingColumn = RATING_COLUMN[type];

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thNum}>{tRankings("colRank")}</th>
            <th style={th}>{tRankings("colName")}</th>
            <th style={th}>{tRankings("colClub")}</th>
            <th style={thNum}>{tRankings("colBirthYear")}</th>
            <th style={thNum}>{t("colRating")}</th>
            <th style={thNum} title={t("percentileHint")}>
              {t("colPercentile")}
            </th>
            <th style={thNum} title={t("deltaHint")}>
              {t("colDelta")} ({tRankings(`window_${window}`)})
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
                <td style={tdNum}>{row.birthYear ?? "—"}</td>
                <td style={tdNum}>{row[ratingColumn] ?? "—"}</td>
                <td style={tdNum}>
                  {row.percentile !== null
                    ? tRankings("topShare", {
                        share: topSharePercent(row.percentile),
                      })
                    : "—"}
                </td>
                <td
                  style={{
                    ...tdNumStrong,
                    color:
                      row.delta > 0
                        ? "var(--bg-ok, #3d6536)"
                        : row.delta < 0
                          ? "var(--bg-err, #a8341f)"
                          : "var(--bg-muted, #666)",
                  }}
                >
                  {row.delta > 0 ? "+" : ""}
                  {format.number(row.delta, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td style={td} colSpan={7}>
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
