import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { MoverRow } from "@/lib/rankings/movers";

/**
 * Server-rendered biggest-movers table: rank, player, club, the signed delta as
 * the visual anchor (▲/▼ + colour), then previous → current. Sibling of
 * TalentTable — same link/label conventions and inline style objects.
 */
export async function MoverTable({ rows }: { rows: MoverRow[] }) {
  const t = await getTranslations("movers");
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
            <th style={thNum} title={t("deltaHint")}>
              {t("colDelta")}
            </th>
            <th style={thNum}>{t("colChange")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.subjectKey}-${row.rank}`}>
              <td style={tdNum}>{row.rank}</td>
              <td style={td}>
                {row.title && (
                  <span style={{ fontWeight: 600, marginRight: 6 }}>
                    {row.title}
                  </span>
                )}
                {row.profileHref ? (
                  <Link href={row.profileHref}>{row.name}</Link>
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
              <td
                style={{
                  ...tdNumStrong,
                  fontSize: "1.15em",
                  color:
                    row.delta > 0
                      ? "var(--bg-ok, #3d6536)"
                      : row.delta < 0
                        ? "var(--bg-err, #a8341f)"
                        : "var(--bg-muted, #666)",
                }}
              >
                <span aria-hidden="true">{row.delta > 0 ? "▲" : "▼"}</span>{" "}
                {row.delta > 0 ? "+" : ""}
                {row.delta}
              </td>
              <td style={tdNum}>
                <span style={{ color: "var(--bg-muted, #666)" }}>
                  {row.previousRating}
                </span>{" "}
                → <strong>{row.currentRating}</strong>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td style={td} colSpan={6}>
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
