import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { PipelineRow } from "@/lib/clubs/talent-pipeline-query";
import {
  formatSignedDelta,
  formatSignedInt,
  signColor,
} from "@/lib/clubs/talent-pipeline-format";

/**
 * Server-rendered club Talent-Pipeline leaderboard table (Nachwuchsschmiede-
 * Index). Sibling of the talent-finder table — same link/label conventions,
 * centered on the four youth-development metric columns. Every metric column
 * carries a `title` hint explaining what it measures (UX sweep: not only the
 * new columns).
 */
export async function TalentPipelineTable({
  rows,
  startRank,
}: {
  rows: PipelineRow[];
  startRank: number;
}) {
  const t = await getTranslations("clubs");

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thNum}>{t("colRank")}</th>
            <th style={th}>{t("colName")}</th>
            <th style={th}>{t("colCity")}</th>
            <th style={thNum} title={t("hintYouthCount")}>
              {t("colMembers")}
            </th>
            <th style={thNum} title={t("hintYouthCount")}>
              {t("colYouthCount")}
            </th>
            <th style={thNum} title={t("hintYouthDelta")}>
              {t("colYouthDelta")}
            </th>
            <th style={thNum} title={t("hintYouthTop10")}>
              {t("colYouthTop10")}
            </th>
            <th style={thNum} title={t("hintYouthAgeAdjusted")}>
              {t("colYouthAgeAdjusted")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.slug}>
              <td style={tdNum}>{startRank + i}</td>
              <td style={td}>
                <Link href={`/public/clubs/${row.slug}`}>{row.name}</Link>
              </td>
              <td style={td}>
                {[row.city, row.state].filter(Boolean).join(" · ") || "—"}
              </td>
              <td style={tdNum}>{row.memberCount}</td>
              <td style={tdNum}>{row.youthCount}</td>
              <td
                style={{
                  ...tdNumStrong,
                  color: signColor(row.youthDeltaMedian12m),
                }}
              >
                {formatSignedDelta(row.youthDeltaMedian12m)}
              </td>
              <td style={tdNum}>{row.youthTop10Count}</td>
              <td style={tdNum}>{formatSignedInt(row.youthAgeAdjustedMedian)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td style={td} colSpan={8}>
                {t("pipelineNoResults")}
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
