import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import type { PerfGapRow } from "@/lib/rankings/perf-gap-query";

/**
 * Server-rendered underrated-player table: persons ordered by how far their
 * platform tournament performance exceeds their published DWZ. Sibling of
 * TalentTable — same link/label conventions, centered on the ±gap column
 * (green above the rating, red below, like the talent delta column).
 */
export async function PerfGapTable({ rows }: { rows: PerfGapRow[] }) {
  const t = await getTranslations("perfGap");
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
            <th style={thNum}>{t("colDwz")}</th>
            <th style={thNum} title={t("gapHint")}>
              {t("colGap")}
            </th>
            <th style={thNum} title={t("gamesHint")}>
              {t("colGames")}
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
                <td style={tdNum}>{row.dwz ?? "—"}</td>
                <td
                  style={{
                    ...tdNumStrong,
                    color:
                      row.gap > 0
                        ? "var(--bg-ok, #3d6536)"
                        : row.gap < 0
                          ? "var(--bg-err, #a8341f)"
                          : "var(--bg-muted, #666)",
                  }}
                >
                  {row.gap > 0 ? "+" : ""}
                  {row.gap}
                </td>
                <td style={tdNum}>{row.games}</td>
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
