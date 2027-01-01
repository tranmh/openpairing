"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { LocaleFormat } from "@/lib/locale-format";
import type {
  KioskStandingsRowIndividual,
  KioskStandingsRowTeam,
  KioskStandingsSnapshot,
} from "@/lib/kiosk/snapshots";
import { fideFlavor } from "@/lib/public/fide-flavor";
import { withdrawnRowClass } from "@/lib/withdrawn-row";
import { ZoneLegend, ZoneMarker, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";
import { DeductionMark, LeagueTableNotes } from "@/components/league/table-notes";
import { tiebreakAbbreviation, tiebreakName } from "@/lib/tiebreak/label-key";
import { TiebreakLabel } from "@/components/tournament/tiebreak-label";

function formatTiebreak(format: LocaleFormat, value: number): string {
  if (Number.isInteger(value)) return value.toString();
  return format.tiebreak(value);
}

const HEAD_FS: React.CSSProperties = { fontSize: "0.75rem" };
const CELL: React.CSSProperties = { padding: "18px 14px" };
const CELL_RIGHT: React.CSSProperties = { padding: "18px 14px", textAlign: "right" };

function tableShell(children: React.ReactNode) {
  return (
    <div style={{ border: "1px solid var(--bg-rule)", background: "var(--bg-surface)" }}>
      {children}
    </div>
  );
}

function emptyState(text: string) {
  return (
    <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>{text}</p>
  );
}

function dropBanner(message: string) {
  return (
    <div
      role="status"
      className="bg-tag warn"
      style={{
        display: "block",
        padding: "10px 14px",
        fontSize: "0.8125rem",
        letterSpacing: ".06em",
        marginBottom: 14,
      }}
    >
      {message}
    </div>
  );
}

type TiebreakColumns = { type: string; abbreviation: string }[];

/**
 * An individual score table. `labelledBy` names the table by its group heading
 * (a grouped stage); an ungrouped table renders exactly as before without it.
 */
function individualTable(
  format: LocaleFormat,
  rows: KioskStandingsRowIndividual[],
  tiebreakColumns: TiebreakColumns,
  headers: { name: string; rating: string; score: string },
  testId: string,
  labelledBy?: string,
) {
  return tableShell(
    <table
      className="bg-table"
      data-testid={testId}
      style={{ fontSize: "1.375rem" }}
      {...(labelledBy ? { "aria-labelledby": labelledBy } : {})}
    >
      <thead>
        <tr>
          <th style={{ ...HEAD_FS, width: 90 }}>#</th>
          <th style={HEAD_FS}>{headers.name}</th>
          <th style={{ ...HEAD_FS, width: 140, textAlign: "right" }}>{headers.rating}</th>
          <th style={{ ...HEAD_FS, width: 160, textAlign: "right" }}>{headers.score}</th>
          {tiebreakColumns.map((c) => (
            <th key={c.type} style={{ ...HEAD_FS, textAlign: "right" }}>
              <TiebreakLabel column={c} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr
            key={row.playerId}
            className={withdrawnRowClass(i < 3 ? "lead" : "", row.withdrawn)}
          >
            <td className="num" style={CELL}>
              <span className="rank" style={{ fontSize: "1rem", minWidth: 30, padding: i < 3 ? "3px 8px" : 0 }}>
                {row.rank}
              </span>
            </td>
            <td style={{ ...CELL, fontWeight: i < 3 ? 600 : 500 }}>{row.name}</td>
            <td className="num right" style={{ ...CELL_RIGHT, color: "var(--bg-muted)", fontSize: "1.125rem" }}>
              {row.rating}
            </td>
            <td className="num right" style={{ ...CELL_RIGHT, fontWeight: 700 }}>
              {format.score(row.score)}
            </td>
            {row.tiebreaks.map((tb, idx) => (
              <td key={idx} className="num right" style={CELL_RIGHT}>
                {formatTiebreak(format, tb.value)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>,
  );
}

/** A row's zone mark (team leagues), as the snapshot carries it. */
function kioskZone(row: KioskStandingsRowTeam) {
  return row.zone
    ? { zone: row.zone, undecided: row.zoneUndecided === true, ...(row.zonePlayoff ? { playoff: true } : {}) }
    : undefined;
}

/** The rows' zone marks by team id (the legend's input). */
function kioskZoneMarks(rows: KioskStandingsRowTeam[]) {
  const marks = new Map<string, { zone: "PROMOTION" | "RELEGATION"; undecided: boolean; playoff?: boolean }>();
  for (const row of rows) {
    const mark = kioskZone(row);
    if (mark) marks.set(row.teamId, mark);
  }
  return marks;
}

/** A team score table (see `individualTable` for `labelledBy`). */
function teamTable(
  format: LocaleFormat,
  rows: KioskStandingsRowTeam[],
  tiebreakColumns: TiebreakColumns,
  headers: { team: string; avgRating: string; mp: string; gp: string },
  testId: string,
  labelledBy?: string,
  zoneLabels?: ZoneLabels,
  deductionLabel?: string,
) {
  return tableShell(
    <table
      className="bg-table"
      data-testid={testId}
      style={{ fontSize: "1.375rem" }}
      {...(labelledBy ? { "aria-labelledby": labelledBy } : {})}
    >
      <thead>
        <tr>
          <th style={{ ...HEAD_FS, width: 90 }}>#</th>
          <th style={HEAD_FS}>{headers.team}</th>
          <th style={{ ...HEAD_FS, textAlign: "right" }}>{headers.avgRating}</th>
          <th style={{ ...HEAD_FS, textAlign: "right" }}>{headers.mp}</th>
          <th style={{ ...HEAD_FS, textAlign: "right" }}>{headers.gp}</th>
          {tiebreakColumns.map((c) => (
            <th key={c.type} style={{ ...HEAD_FS, textAlign: "right" }}>
              <TiebreakLabel column={c} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={row.teamId} className={withdrawnRowClass(`${i < 3 ? "lead" : ""} ${zoneRowClass(kioskZone(row))}`.trim(), row.withdrawn)}>
            <td className="num" style={CELL}>
              <span className="rank" style={{ fontSize: "1rem", minWidth: 30, padding: i < 3 ? "3px 8px" : 0 }}>
                {row.rank}
              </span>
              {zoneLabels && <ZoneMarker mark={kioskZone(row)} labels={zoneLabels} />}
            </td>
            <td style={{ ...CELL, fontWeight: i < 3 ? 600 : 500 }}>{row.name}</td>
            <td className="num right" style={{ ...CELL_RIGHT, color: "var(--bg-muted)", fontSize: "1.125rem" }}>
              {row.averageRating}
            </td>
            <td className="num right" style={{ ...CELL_RIGHT, fontWeight: 700 }}>
              {format.score(row.matchPoints)}
              {deductionLabel && <DeductionMark show={row.deducted === true} label={deductionLabel} />}
            </td>
            <td className="num right" style={CELL_RIGHT}>{format.score(row.gamePoints)}</td>
            {row.tiebreaks.map((tb, idx) => (
              <td key={idx} className="num right" style={CELL_RIGHT}>
                {formatTiebreak(format, tb.value)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>,
  );
}

/**
 * The tiebreak columns by name (team leagues, Phase 6 item 8): a league
 * division's kiosk table names its abbreviated columns as the public
 * division table does.
 */
function TiebreakLegend({ columns }: { columns: TiebreakColumns }) {
  const t = useTranslations("kiosk");
  const tLabels = useTranslations("tiebreak.labels");
  const tAbbreviations = useTranslations("tiebreak.abbreviations");
  if (columns.length === 0) return null;
  return (
    <p data-testid="kiosk-tiebreak-legend" style={{ fontSize: "0.9375rem", color: "var(--bg-muted)", margin: "12px 0 0" }}>
      <span style={{ fontWeight: 600 }}>{t("tiebreakLegend")}:</span>{" "}
      {columns.map((c) => `${tiebreakAbbreviation(c, tAbbreviations)} = ${tiebreakName(c, tLabels)}`).join(" · ")}
    </p>
  );
}

/** The heading of one group table (the WAM groups' heading style). */
const GROUP_HEADING: React.CSSProperties = { fontSize: "1.75rem", fontWeight: 600, margin: "0 0 10px", letterSpacing: "-.02em" };

/**
 * The Endstand a kiosk shows once the pipeline's terminal stage is COMPLETED. The
 * snapshot only carries `finalRanking` in that case (see `KioskStageContext`), so the
 * mere presence of the field is the "this is final" signal — a partial ranking is
 * never sent and therefore can never be shown as a result.
 */
function finalRankingTable(
  rows: NonNullable<KioskStandingsSnapshot["finalRanking"]>,
  heading: string,
  nameHeader: string,
  stageHeader: string,
) {
  return (
    <div data-testid="kiosk-final-ranking" style={{ marginBottom: 28 }}>
      <h3 style={{ fontSize: "1.75rem", fontWeight: 600, margin: "0 0 10px", letterSpacing: "-.02em" }}>
        {heading}
      </h3>
      {tableShell(
        <table className="bg-table" style={{ fontSize: "1.375rem" }}>
          <thead>
            <tr>
              <th style={{ ...HEAD_FS, width: 90 }}>#</th>
              <th style={HEAD_FS}>{nameHeader}</th>
              <th style={HEAD_FS}>{stageHeader}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.entrantId} className={i < 3 ? "lead" : ""}>
                <td className="num" style={CELL}>
                  {row.rank}
                </td>
                <td style={CELL}>{row.name}</td>
                <td style={CELL}>{row.exitStageName}</td>
              </tr>
            ))}
          </tbody>
        </table>,
      )}
    </div>
  );
}

export function KioskStandingsView({ snapshot }: { snapshot: KioskStandingsSnapshot }) {
  const t = useTranslations("kiosk");
  const tStages = useTranslations("stages");
  const tCommon = useTranslations("common");
  const tStandings = useTranslations("standings");
  const tT = useTranslations("tournament");
  const tLeague = useTranslations("league");
  const format = useFormat();
  const zoneLabels: ZoneLabels = {
    promotion: tLeague("zones.promotion"),
    relegation: tLeague("zones.relegation"),
    undecided: tLeague("zones.undecided"),
    legendTitle: tLeague("zones.legend"),
    playoffPromotion: tLeague("zones.playoffPromotion"),
    playoffRelegation: tLeague("zones.playoffRelegation"),
  };
  const dropMsg = tStandings("tiebreakDroppedUnratedPresent");
  const flavor = fideFlavor(snapshot);
  const ratingHeader = tT("ratingHeaderFide", { fideType: flavor });
  const avgRatingHeader = tT("avgRatingHeaderShortFide", { fideType: flavor });

  // Multi-stage pipeline only; a classic tournament's snapshot carries neither field.
  const stageHeading = snapshot.stageName ? (
    <p
      data-testid="kiosk-stage-name"
      style={{ fontSize: "0.875rem", color: "var(--bg-muted)", margin: "0 0 10px", letterSpacing: ".08em" }}
    >
      {snapshot.stageName}
    </p>
  ) : null;
  const finalRanking =
    snapshot.finalRanking && snapshot.finalRanking.length > 0
      ? finalRankingTable(
          snapshot.finalRanking,
          tStages("tabs.finalRanking"),
          tCommon("name"),
          tStages("tabs.exitStage"),
        )
      : null;

  if (snapshot.variant === "wam") {
    if (snapshot.groups.length === 0) return emptyState(t("noStandingsYet"));
    return (
      <div data-testid="kiosk-standings-wam" style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        {snapshot.groups.map((g) => (
          <div key={g.groupName}>
            <h3 style={GROUP_HEADING}>
              {t("group")} {g.groupName}{" "}
              <span className="mono" style={{ fontSize: "0.875rem", color: "var(--bg-muted)", fontWeight: 400 }}>
                ({g.completedRounds}/{g.totalRounds})
              </span>
            </h3>
            {g.tiebreaksDroppedUnrated && dropBanner(dropMsg)}
            {tableShell(
              <table className="bg-table" style={{ fontSize: "1.375rem" }}>
                <thead>
                  <tr>
                    <th style={{ ...HEAD_FS, width: 90 }}>#</th>
                    <th style={HEAD_FS}>{t("name")}</th>
                    <th style={{ ...HEAD_FS, width: 140, textAlign: "right" }}>{ratingHeader}</th>
                    <th style={{ ...HEAD_FS, width: 160, textAlign: "right" }}>{t("score")}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((row, i) => (
                    <tr key={row.playerId} className={i < 3 ? "lead" : ""}>
                      <td className="num" style={CELL}>
                        <span className="rank" style={{ fontSize: "1rem", minWidth: 30, padding: i < 3 ? "3px 8px" : 0 }}>
                          {row.rank}
                        </span>
                      </td>
                      <td style={{ ...CELL, fontWeight: i < 3 ? 600 : 500 }}>{row.name}</td>
                      <td className="num right" style={{ ...CELL_RIGHT, color: "var(--bg-muted)", fontSize: "1.125rem" }}>
                        {row.rating}
                      </td>
                      <td className="num right" style={{ ...CELL_RIGHT, fontWeight: 700 }}>
                        {format.score(row.score)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>,
            )}
          </div>
        ))}
      </div>
    );
  }

  if (snapshot.variant === "grouped") {
    // A grouped round-robin stage (open issues A12): one table per StageGroup,
    // headed by its label and stacked like the WAM groups; ranks restart in
    // every group because the groups never played each other.
    if (snapshot.groups.length === 0) return finalRanking ?? emptyState(t("noStandingsYet"));
    return (
      <div>
        {finalRanking}
        {stageHeading}
        <div data-testid="kiosk-standings-grouped" style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          {snapshot.kind === "team"
            ? snapshot.groups.map((g) => (
                <section key={g.groupId} data-testid="kiosk-standings-group">
                  <h3 id={`kiosk-group-${g.groupId}`} style={GROUP_HEADING}>{g.label}</h3>
                  {g.tiebreaksDroppedUnrated && dropBanner(dropMsg)}
                  {teamTable(
                    format,
                    g.rows,
                    g.tiebreakColumns,
                    { team: t("team"), avgRating: avgRatingHeader, mp: t("mp"), gp: t("gp") },
                    "kiosk-standings-team",
                    `kiosk-group-${g.groupId}`,
                  )}
                </section>
              ))
            : snapshot.groups.map((g) => (
                <section key={g.groupId} data-testid="kiosk-standings-group">
                  <h3 id={`kiosk-group-${g.groupId}`} style={GROUP_HEADING}>{g.label}</h3>
                  {g.tiebreaksDroppedUnrated && dropBanner(dropMsg)}
                  {individualTable(
                    format,
                    g.rows,
                    g.tiebreakColumns,
                    { name: t("name"), rating: ratingHeader, score: t("score") },
                    "kiosk-standings",
                    `kiosk-group-${g.groupId}`,
                  )}
                </section>
              ))}
        </div>
      </div>
    );
  }

  if (snapshot.variant === "team") {
    if (snapshot.rows.length === 0) return emptyState(t("noStandingsYet"));
    return (
      <div>
        {finalRanking}
        {stageHeading}
        {snapshot.tiebreaksDroppedUnrated && dropBanner(dropMsg)}
        {teamTable(format, snapshot.rows, snapshot.tiebreakColumns, {
          team: t("team"),
          avgRating: avgRatingHeader,
          mp: t("mp"),
          gp: t("gp"),
        }, "kiosk-standings-team", undefined, zoneLabels, tLeague("notes.markLabel"))}
        <ZoneLegend marks={kioskZoneMarks(snapshot.rows)} labels={zoneLabels} />
        {snapshot.leagueDivision && <TiebreakLegend columns={snapshot.tiebreakColumns} />}
        <LeagueTableNotes
          notes={snapshot.notes ?? []}
          title={tLeague("notes.title")}
          text={(note) => tLeague(`notes.${note.key}`, note.params)}
        />
      </div>
    );
  }

  if (snapshot.rows.length === 0) {
    // A pipeline whose bracket has not started yet has no score table, but its
    // Endstand (if the pipeline is finished) is still the interesting screen.
    return finalRanking ?? emptyState(t("noStandingsYet"));
  }

  return (
    <div>
      {finalRanking}
      {stageHeading}
      {snapshot.tiebreaksDroppedUnrated && dropBanner(dropMsg)}
      {individualTable(format, snapshot.rows, snapshot.tiebreakColumns, {
        name: t("name"),
        rating: ratingHeader,
        score: t("score"),
      }, "kiosk-standings")}
    </div>
  );
}
