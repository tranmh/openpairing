"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { LocaleFormat } from "@/lib/locale-format";
import type { KioskCrosstableSnapshot } from "@/lib/kiosk/snapshots";
import { formatTeamCrosstableResult, teamCrosstableHasStruck, type CrosstableRow, type TeamCrosstableRow } from "@/lib/reports/crosstable";
import { StruckLegend, TeamCrosstableResults } from "@/components/reports/struck-result";
import { DeductionMark, LeagueTableNotes } from "@/components/league/table-notes";
import type { LeagueTableNote } from "@/lib/league/table-notes";

type IndividualRows = CrosstableRow[];
type TeamRows = TeamCrosstableRow[];

const HEAD: React.CSSProperties = { fontSize: "0.75rem" };
const CELL: React.CSSProperties = { padding: "12px 12px" };
const CELL_CENTER: React.CSSProperties = { padding: "12px 12px", textAlign: "center" };
const CELL_RIGHT: React.CSSProperties = { padding: "12px 12px", textAlign: "right" };

const EMPTY_CELL: React.CSSProperties = {
  ...CELL_CENTER,
  background: "var(--bg-bg2)",
  color: "var(--bg-muted)",
};

function shell(children: React.ReactNode) {
  return (
    <div style={{ border: "1px solid var(--bg-rule)", background: "var(--bg-surface)", overflowX: "auto" }}>
      {children}
    </div>
  );
}

/**
 * A team crosstable. `labelledBy` names the table by its group heading (a
 * grouped stage); an ungrouped table renders exactly as before without it.
 */
function teamCrosstable(
  format: LocaleFormat,
  rows: TeamRows,
  headers: { team: string; mp: string; struckResult: string; struckLegend: string; deducted: string },
  labelledBy?: string,
  notes?: { notes: readonly LeagueTableNote[]; title: string; text: (note: LeagueTableNote) => string },
) {
  const cellCount = rows[0]?.cells.length ?? 0;
  return shell(
    <>
    <table
      className="bg-table"
      data-testid="kiosk-crosstable-team"
      style={{ fontSize: "1.125rem" }}
      {...(labelledBy ? { "aria-labelledby": labelledBy } : {})}
    >
      <thead>
        <tr>
          <th style={{ ...HEAD, width: 60 }}>#</th>
          <th style={HEAD}>{headers.team}</th>
          <th style={{ ...HEAD, textAlign: "right" }}>{headers.mp}</th>
          {Array.from({ length: cellCount }).map((_, i) => (
            <th key={i} style={{ ...HEAD, textAlign: "center", width: 60 }}>
              {i + 1}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={row.teamId} className={i < 3 ? "lead" : ""}>
            <td className="num" style={CELL}>
              <span className="rank" style={{ fontSize: "0.875rem", minWidth: 24, padding: i < 3 ? "2px 6px" : 0 }}>
                {row.rank}
              </span>
            </td>
            <td style={{ ...CELL, fontWeight: i < 3 ? 600 : 500 }}>
              {row.name}
              <DeductionMark show={row.deducted === true} label={headers.deducted} />
            </td>
            <td className="num right" style={{ ...CELL_RIGHT, fontWeight: 700 }}>
              {format.score(row.matchPoints)}
            </td>
            {row.cells.map((cell, idx) => (
              <td
                key={idx}
                className="num center"
                style={cell === null ? EMPTY_CELL : CELL_CENTER}
              >
                {cell === null
                  ? "X"
                  : <TeamCrosstableResults results={cell.results} format={(x) => formatTeamCrosstableResult(x, String)} label={headers.struckResult} />}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    <StruckLegend show={teamCrosstableHasStruck(rows)} text={headers.struckLegend} />
    {notes && <LeagueTableNotes {...notes} />}
    </>,
  );
}

/** An individual crosstable (see `teamCrosstable` for `labelledBy`). */
function individualCrosstable(
  format: LocaleFormat,
  rows: IndividualRows,
  headers: { name: string; rating: string; score: string },
  labelledBy?: string,
) {
  const cellCount = rows[0]?.cells.length ?? 0;
  return shell(
    <table
      className="bg-table"
      data-testid="kiosk-crosstable"
      style={{ fontSize: "1.125rem" }}
      {...(labelledBy ? { "aria-labelledby": labelledBy } : {})}
    >
      <thead>
        <tr>
          <th style={{ ...HEAD, width: 60 }}>#</th>
          <th style={HEAD}>{headers.name}</th>
          <th style={{ ...HEAD, textAlign: "right" }}>{headers.rating}</th>
          <th style={{ ...HEAD, textAlign: "right" }}>{headers.score}</th>
          {Array.from({ length: cellCount }).map((_, i) => (
            <th key={i} style={{ ...HEAD, textAlign: "center", width: 60 }}>
              {i + 1}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={row.playerId} className={i < 3 ? "lead" : ""}>
            <td className="num" style={CELL}>
              <span className="rank" style={{ fontSize: "0.875rem", minWidth: 24, padding: i < 3 ? "2px 6px" : 0 }}>
                {row.rank}
              </span>
            </td>
            <td style={{ ...CELL, fontWeight: i < 3 ? 600 : 500 }}>{row.name}</td>
            <td className="num right" style={{ ...CELL_RIGHT, color: "var(--bg-muted)" }}>{row.rating}</td>
            <td className="num right" style={{ ...CELL_RIGHT, fontWeight: 700 }}>
              {format.score(row.score)}
            </td>
            {row.cells.map((cell, idx) => (
              <td key={idx} className="num center" style={cell === null ? EMPTY_CELL : CELL_CENTER}>
                {cell === null ? "X" : cell.results.map((r) => r.score).join(" ")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>,
  );
}

/** The heading of one group's crosstable (the kiosk's group heading style). */
const GROUP_HEADING: React.CSSProperties = { fontSize: "1.75rem", fontWeight: 600, margin: "0 0 10px", letterSpacing: "-.02em" };

export function KioskCrosstableView({
  snapshot,
}: {
  snapshot: KioskCrosstableSnapshot;
}) {
  const t = useTranslations("kiosk");
  const format = useFormat();
  const tr = useTranslations("reports");
  const tn = useTranslations("league.notes");
  const teamHeaders = {
    team: t("team"),
    mp: t("mp"),
    struckResult: tr("struckResult"),
    struckLegend: tr("struckLegend"),
    deducted: tn("markLabel"),
  };

  if (snapshot.variant === "grouped") {
    // A grouped round-robin stage (open issues A12): one crosstable per
    // StageGroup, headed by its label, stacked like the standings' groups.
    if (snapshot.groups.length === 0) {
      return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noStandingsYet")}</p>;
    }
    return (
      <div data-testid="kiosk-crosstable-grouped" style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        {snapshot.kind === "team"
          ? snapshot.groups.map((g) => (
              <section key={g.groupId} data-testid="kiosk-crosstable-group">
                <h3 id={`kiosk-cross-group-${g.groupId}`} style={GROUP_HEADING}>{g.label}</h3>
                {teamCrosstable(format, g.rows, teamHeaders, `kiosk-cross-group-${g.groupId}`)}
              </section>
            ))
          : snapshot.groups.map((g) => (
              <section key={g.groupId} data-testid="kiosk-crosstable-group">
                <h3 id={`kiosk-cross-group-${g.groupId}`} style={GROUP_HEADING}>{g.label}</h3>
                {individualCrosstable(format,
                  g.rows,
                  { name: t("name"), rating: t("rating"), score: t("score") },
                  `kiosk-cross-group-${g.groupId}`,
                )}
              </section>
            ))}
      </div>
    );
  }

  if (snapshot.rows.length === 0) {
    return <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{t("noStandingsYet")}</p>;
  }

  if (snapshot.variant === "team") {
    // The league footnotes (Phase 2b review finding 12), as the standings show them.
    return teamCrosstable(format, snapshot.rows, teamHeaders, undefined, {
      notes: snapshot.notes ?? [],
      title: tn("title"),
      text: (note) => tn(note.key, note.params),
    });
  }

  return individualCrosstable(format, snapshot.rows, { name: t("name"), rating: t("rating"), score: t("score") });
}
