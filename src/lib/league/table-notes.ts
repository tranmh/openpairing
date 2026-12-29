/**
 * The footnotes of a league division's table (docs/plans/team-leagues.md,
 * Phase 2b): every point deduction (`TeamPenalty`, finding P5) with its
 * reason and date, the board points the SVW § 15 (6) rule deducted (P8), and
 * the rule that withdrawn teams rank last (P6). One structure for the
 * dashboard, the public page, the kiosk snapshot and the Excel export; each
 * renders it with its own translator (i18n keys `league.notes.<key>`).
 *
 * Pure: no database access.
 */

/** A stored deduction as the notes show it. */
export interface PenaltyNoteInput {
  teamId: string;
  matchPoints: number;
  boardPoints: number;
  reason: string;
  /** ISO date (yyyy-mm-dd) or a Date. */
  decidedOn: string | Date;
  fromRound?: number | null;
}

export interface TableNoteRow {
  teamId: string;
  name: string;
  withdrawn?: boolean;
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): the withdrawn team's treatment. */
  withdrawal?: "STRUCK" | "FORFEIT_REST";
  penalty?: { matchPoints: number; boardPoints: number };
  forfeitDeduction?: number;
}

export type LeagueTableNote =
  | {
      key: "penalty";
      params: { team: string; matchPoints: string; boardPoints: string; reason: string; date: string };
    }
  | { key: "forfeitDeduction"; params: { team: string; boardPoints: string } }
  | { key: "withdrawnLast"; params: Record<string, never> }
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's matches struck. */
  | { key: "withdrawalStruck"; params: { team: string } }
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's remaining matches scored lost by forfeit. */
  | { key: "withdrawalForfeitRest"; params: { team: string } }
  /** Phase 5 review M1: the table counts captain results the director has not approved yet. */
  | { key: "unconfirmed"; params: { count: number } }
  /** Phase 5 review M1: a public table leaves out captain results awaiting approval. */
  | { key: "heldBack"; params: { count: number } };

/** The captain reports awaiting approval of a table (`TeamStandingsResult.reportCounts`). */
export interface TableReportCounts {
  unconfirmed: number;
  held: number;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const isoDate = (d: string | Date) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));

/**
 * The notes of a table, in table order: the deductions of the teams the
 * table shows (only those in effect for it, `penaltiesInEffect`), then the
 * § 15 (6) deductions, then the withdrawn-last rule when a withdrawn team is
 * in the table, then the captain results awaiting approval the table counts
 * (marked "unconfirmed") or holds back (Phase 5 review M1).
 */
export function leagueTableNotes(
  rows: readonly TableNoteRow[],
  penalties: readonly PenaltyNoteInput[],
  options: { withdrawnLast?: boolean; upToRound?: number; reports?: TableReportCounts } = {},
): LeagueTableNote[] {
  const order = new Map(rows.map((r, i) => [r.teamId, i]));
  const names = new Map(rows.map((r) => [r.teamId, r.name]));
  const notes: LeagueTableNote[] = [];
  const deducted = new Set(rows.filter((r) => r.penalty).map((r) => r.teamId));
  const shown = penalties
    .filter((p) => deducted.has(p.teamId))
    .filter((p) => options.upToRound === undefined || p.fromRound == null || p.fromRound <= options.upToRound)
    .sort((a, b) => order.get(a.teamId)! - order.get(b.teamId)! || isoDate(a.decidedOn).localeCompare(isoDate(b.decidedOn)));
  for (const p of shown) {
    notes.push({
      key: "penalty",
      params: {
        team: names.get(p.teamId) ?? p.teamId,
        matchPoints: num(p.matchPoints),
        boardPoints: num(p.boardPoints),
        reason: p.reason,
        date: isoDate(p.decidedOn),
      },
    });
  }
  for (const row of rows) {
    if (row.forfeitDeduction) {
      notes.push({ key: "forfeitDeduction", params: { team: row.name, boardPoints: num(row.forfeitDeduction) } });
    }
  }
  for (const row of rows) {
    if (row.withdrawal === "STRUCK") notes.push({ key: "withdrawalStruck", params: { team: row.name } });
    else if (row.withdrawal === "FORFEIT_REST") notes.push({ key: "withdrawalForfeitRest", params: { team: row.name } });
  }
  if (options.withdrawnLast && rows.some((r) => r.withdrawn)) notes.push({ key: "withdrawnLast", params: {} });
  if (options.reports && options.reports.unconfirmed > 0) notes.push({ key: "unconfirmed", params: { count: options.reports.unconfirmed } });
  if (options.reports && options.reports.held > 0) notes.push({ key: "heldBack", params: { count: options.reports.held } });
  return notes;
}

/** Whether a row's totals carry a deduction (its footnote mark). */
export function rowHasDeduction(row: Pick<TableNoteRow, "penalty" | "forfeitDeduction">): boolean {
  return Boolean(row.penalty || row.forfeitDeduction);
}
