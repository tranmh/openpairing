import Link from "next/link";
import { getTranslations, getFormatter } from "next-intl/server";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import type { MilestoneRecordRow } from "@/lib/rankings/milestone-query";

/**
 * Server-rendered milestone record board: the youngest players who ever reached
 * a threshold, youngest first. Sibling of TalentTable — same link/label
 * conventions, centered on the age-at-crossing column. Left-censored rows
 * (shown only when the toggle is on) display "≤ age" with a minimum-known-age
 * tooltip; the age column header documents the July-1 birth-year convention.
 */
export async function MilestoneTable({ rows }: { rows: MilestoneRecordRow[] }) {
  const t = await getTranslations("milestones");
  const tRankings = await getTranslations("rankings");
  const format = await getFormatter();

  const fmtAge = (age: number) =>
    format.number(age, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thNum}>{tRankings("colRank")}</th>
            <th style={th}>{tRankings("colName")}</th>
            <th style={th}>{tRankings("colClub")}</th>
            <th style={th}>{tRankings("colRegion")}</th>
            <th style={thNum}>{tRankings("colBirthYear")}</th>
            <th style={thNum} title={t("ageConventionHint")}>
              {t("colAge")}
            </th>
            <th style={thNum}>{t("colDate")}</th>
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
              <tr key={`${row.rank}-${row.name}`}>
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
                <td style={td}>{row.state ?? "—"}</td>
                <td style={tdNum}>{row.birthYear ?? "—"}</td>
                <td style={tdNumStrong}>
                  {row.censored ? (
                    <span title={t("censoredHint")}>
                      {t("censoredTag", { age: fmtAge(row.ageAtCrossing) })}
                    </span>
                  ) : (
                    fmtAge(row.ageAtCrossing)
                  )}
                </td>
                <td style={tdNum}>
                  {format.dateTime(new Date(row.observedAt), {
                    year: "numeric",
                    month: "2-digit",
                  })}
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
