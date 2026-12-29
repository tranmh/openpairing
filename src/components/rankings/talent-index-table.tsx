import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import type { TalentIndexRow } from "@/lib/rankings/age-adjusted-query";
import { topSharePercent } from "@/lib/rankings/percentile";
import { formatAgeAdjusted } from "@/lib/rankings/age-adjusted";

/**
 * Server-rendered Age-adjusted rating table: rated players of all ages ordered
 * by their age-cohort standing (bracket percentile — the emphasized column and
 * the sort key). The signed age-adjusted score (rating − cohort median) sits
 * alongside; it can be "—" even when a percentile is present, when the exact
 * birth-year cohort is below MIN_COHORT_SIZE. Each row already carries its
 * type's rating/score/percentile (extracted in queryTalentIndex), so the table
 * is rating-type-agnostic.
 */
export async function TalentIndexTable({ rows }: { rows: TalentIndexRow[] }) {
  const t = await getTranslations("talentIndex");
  const tRankings = await getTranslations("rankings");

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
            <th style={thNumStrong} title={t("percentileHint")}>
              {t("colPercentile")}
            </th>
            <th style={thNum} title={t("formula")}>
              {t("colScore")}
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
                <td style={tdNum}>{row.rating ?? "—"}</td>
                <td style={tdNumStrong}>
                  {row.percentile !== null
                    ? tRankings("topShare", {
                        share: topSharePercent(row.percentile),
                      })
                    : "—"}
                </td>
                <td style={tdNum}>{formatAgeAdjusted(row.score)}</td>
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
const thNumStrong: React.CSSProperties = { ...thNum, fontWeight: 700 };
const td: React.CSSProperties = {
  padding: "8px",
  borderBottom: "1px solid var(--border, #eee)",
};
const tdNum: React.CSSProperties = { ...td, textAlign: "right" };
const tdNumStrong: React.CSSProperties = { ...tdNum, fontWeight: 700 };
