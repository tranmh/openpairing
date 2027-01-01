/**
 * The round-by-round progress of a league division's public page
 * (docs/plans/team-leagues.md, Phase 6): the public progress table
 * (`loadTeamProgressTable({ publicView: true })`, the cells of the public
 * crosstable page's progress view) — per round the opponent's position and
 * the match result, underneath the running match points. Server component.
 */
import { getTranslations } from "next-intl/server";
import type { loadTeamProgressTable } from "@/lib/reports/progress-data";
import { formatProgressPoints, formatTeamProgressCell, teamProgressHasStruck } from "@/lib/reports/progress";
import { StruckLegend, StruckText } from "@/components/reports/struck-result";
import { DeductionMark } from "@/components/league/table-notes";

export async function DivisionProgressView({ table }: { table: Awaited<ReturnType<typeof loadTeamProgressTable>> }) {
  const tr = await getTranslations("reports");
  const tn = await getTranslations("league.notes");
  if (table.rows.length === 0 || table.roundNumbers.length === 0) return null;
  return (
    <section aria-labelledby="division-progress-heading" data-testid="division-progress">
      <h2 id="division-progress-heading" className="bg-h2" style={{ marginBottom: 14 }}>
        {tr("progressTable")}
      </h2>
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }}>
          <thead>
            <tr>
              <th scope="col" className="rank">{tr("progressColRank")}</th>
              <th scope="col">{tr("progressColTeam")}</th>
              {table.roundNumbers.map((n) => (
                <th key={n} scope="col" className="center" style={{ minWidth: 44 }}>
                  {tr("progressColRound", { round: n })}
                </th>
              ))}
              <th scope="col" className="right">{tr("progressColMatchPoints")}</th>
              <th scope="col" className="right">{tr("progressColGamePoints")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.teamId}>
                <td className="num">{row.position}</td>
                <th
                  scope="row"
                  style={{ fontWeight: 500, whiteSpace: "nowrap", textAlign: "start", ...(row.withdrawn ? { color: "var(--bg-muted)" } : {}) }}
                >
                  {row.name}
                  <DeductionMark show={row.deducted === true} label={tn("markLabel")} />
                </th>
                {row.cells.map((cell) => (
                  <td key={cell.roundNumber} className="num center" style={{ whiteSpace: "nowrap" }}>
                    <span style={{ display: "block" }}>
                      <StruckText text={formatTeamProgressCell(cell) || " "} struck={cell.struck} label={tr("struckResult")} />
                    </span>
                    <span style={{ display: "block", fontSize: "0.625rem", color: "var(--bg-muted)" }}>
                      {formatProgressPoints(cell.cumulativeMatchPoints)}
                    </span>
                  </td>
                ))}
                <td className="num right" style={{ fontWeight: 700 }}>
                  {formatProgressPoints(row.matchPoints)}
                </td>
                <td className="num right" style={{ color: "var(--bg-muted)" }}>
                  {formatProgressPoints(row.gamePoints)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ marginTop: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>{tr("progressTeamLegend")}</p>
      <StruckLegend show={teamProgressHasStruck(table)} text={tr("struckLegend")} />
    </section>
  );
}
