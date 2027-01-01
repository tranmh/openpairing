/**
 * The combined table and crosstable of a league division's public page
 * (docs/plans/team-leagues.md, Phase 6): rank with the zone marker, team
 * (linked to its team page), one column per opponent with the match score(s)
 * in a round robin, match points, board points, every tiebreak column in use
 * with its name (header title and a legend), the zone legend, the struck
 * legend and the league footnotes. Server component; the data is
 * `loadDivisionTable` (src/lib/league/public-division-load.ts).
 */
import { TiebreakLabel } from "@/components/tournament/tiebreak-label";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import type { DivisionTable } from "@/lib/league/public-division-load";
import type { LeagueTableNote } from "@/lib/league/table-notes";
import type { ZoneMark } from "@/lib/league/zones";
import { tiebreakAbbreviation, tiebreakName } from "@/lib/tiebreak/label-key";
import { formatTeamCrosstableResult } from "@/lib/reports/crosstable";
import { withdrawnRowClass } from "@/lib/withdrawn-row";
import { ZoneLegend, ZoneMarker, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";
import { DeductionMark, LeagueTableNotes } from "@/components/league/table-notes";
import { StruckLegend, TeamCrosstableResults } from "@/components/reports/struck-result";

export async function zoneLabels(): Promise<ZoneLabels> {
  const tl = await getTranslations("league");
  return {
    promotion: tl("zones.promotion"),
    relegation: tl("zones.relegation"),
    undecided: tl("zones.undecided"),
    legendTitle: tl("zones.legend"),
    playoffPromotion: tl("zones.playoffPromotion"),
    playoffRelegation: tl("zones.playoffRelegation"),
  };
}

export async function DivisionTableView({ table, basePath }: { table: DivisionTable; basePath: string }) {
  const t = await getTranslations("leaguePublic");
  const ts = await getTranslations("standings");
  const tt = await getTranslations("team");
  const tr = await getTranslations("reports");
  const tn = await getTranslations("league.notes");
  const tbl = await getTranslations("tiebreak.labels");
  const tab = await getTranslations("tiebreak.abbreviations");
  const format = await getFormat();
  const labels = await zoneLabels();
  const zones = new Map<string, ZoneMark>(table.rows.filter((r) => r.zone).map((r) => [r.teamId, r.zone!]));
  const hasStruck = table.rows.some((r) => (r.cells ?? []).some((c) => c?.results.some((x) => x.struck)));
  // The column's name: its `tiebreak.labels` key (some spelled differently), else the English label (label-key.ts).
  const nameOf = (col: { type: string; abbreviation: string }) => tiebreakName(col, (key) => tbl(key));

  if (table.rows.length === 0) {
    return (
      <div className="bg-empty">
        <h3>{t("noTeams")}</h3>
      </div>
    );
  }
  return (
    <section aria-labelledby="division-table-heading" data-testid="division-table">
      <h2 id="division-table-heading" className="bg-h2" style={{ marginBottom: 14 }}>
        {t("tableTitle")}{" "}
        <span className="count">
          {table.afterRound !== null
            ? t("afterRound", { round: table.afterRound, total: table.totalRounds })
            : t("noRoundYet")}
        </span>
      </h2>
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.8125rem" }}>
          <thead>
            <tr>
              <th scope="col" className="rank">{ts("rank")}</th>
              <th scope="col">{tt("team")}</th>
              {table.crosstable &&
                table.rows.map((r, i) => (
                  <th key={r.teamId} scope="col" className="center" style={{ width: 40 }} title={r.name}>
                    {i + 1}
                  </th>
                ))}
              <th scope="col" className="right" title={t("matchPointsName")}>{ts("mp")}</th>
              <th scope="col" className="right" title={t("boardPointsName")}>{ts("gp")}</th>
              {table.tiebreakColumns.map((col) => (
                <th key={col.type} scope="col" className="right" title={nameOf(col)}>
                  <TiebreakLabel column={col} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, idx) => (
              <tr key={row.teamId} className={withdrawnRowClass(zoneRowClass(row.zone ?? undefined), row.withdrawn)} data-testid="division-row">
                <td className="num">
                  <span className="rank">{row.rank}</span>
                  <ZoneMarker mark={row.zone ?? undefined} labels={labels} />
                </td>
                <th scope="row" style={{ fontWeight: 600, whiteSpace: "nowrap", textAlign: "start" }}>
                  <span className="text-muted-foreground" style={{ marginRight: 6 }}>{idx + 1}.</span>
                  <Link href={`${basePath}/teams/${row.teamId}`} className="hover:underline">
                    {row.name}
                  </Link>
                  {row.withdrawn && <span style={{ marginLeft: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>({ts("withdrawn")})</span>}
                </th>
                {table.crosstable &&
                  (row.cells ?? []).map((cell, c) => (
                    <td
                      key={c}
                      className="num center"
                      style={cell === null ? { background: "var(--bg-bg2)", color: "var(--bg-muted)" } : undefined}
                    >
                      {cell === null ? "X" : (
                        <TeamCrosstableResults results={cell.results} format={(x) => formatTeamCrosstableResult(x, format.score)} label={tr("struckResult")} />
                      )}
                    </td>
                  ))}
                <td className="num right" style={{ fontWeight: 700 }}>
                  {format.score(row.matchPoints)}
                  <DeductionMark show={row.deducted} label={tn("markLabel")} />
                </td>
                <td className="num right">{format.score(row.gamePoints)}</td>
                {row.tiebreaks.map((v, i) => (
                  <td key={i} className="num right">
                    {format.tiebreak(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ZoneLegend marks={zones} labels={labels} />
      {table.tiebreakColumns.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="tiebreak-legend">
          <span className="font-medium">{t("tiebreakLegend")}:</span>{" "}
          {table.tiebreakColumns.map((c) => `${tiebreakAbbreviation(c, (key) => tab(key))} = ${nameOf(c)}`).join(" · ")}
        </p>
      )}
      <StruckLegend show={hasStruck} text={tr("struckLegend")} />
      <LeagueTableNotes notes={table.notes} title={tn("title")} text={(note: LeagueTableNote) => tn(note.key, note.params)} />
    </section>
  );
}
