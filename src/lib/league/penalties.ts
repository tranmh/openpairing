/**
 * Point deductions of league teams (`TeamPenalty`, docs/plans/team-leagues.md,
 * Phase 2b, finding P5): the reads the tables' footnotes and the penalty
 * routes share. The ranking applies them (`rankTeamStandings`, through
 * `calculateTeamStandings`).
 */
import { db } from "@/lib/db";
import { leagueTableNotes, rowHasDeduction, type LeagueTableNote, type PenaltyNoteInput, type TableNoteRow, type TableReportCounts } from "./table-notes";

export interface TeamPenaltyView extends PenaltyNoteInput {
  id: string;
  teamName: string;
}

/** The deductions of a tournament's teams, oldest decision first. */
export async function loadTeamPenalties(tournamentId: string): Promise<TeamPenaltyView[]> {
  const rows = await db.teamPenalty.findMany({
    where: { tournamentId },
    orderBy: [{ decidedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      teamId: true,
      matchPoints: true,
      boardPoints: true,
      reason: true,
      decidedOn: true,
      fromRound: true,
      team: { select: { name: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    teamId: r.teamId,
    teamName: r.team.name,
    matchPoints: r.matchPoints,
    boardPoints: r.boardPoints,
    reason: r.reason,
    decidedOn: r.decidedOn.toISOString().slice(0, 10),
    fromRound: r.fromRound,
  }));
}

/**
 * The footnotes of a division's table as every surface shows them (Phase 2b
 * review findings 1 / 12: standings, crosstables, progress tables, prize
 * list, kiosk, Excel): the deductions in effect up to `upToRound`, the
 * § 15 (6) deductions of the rows, withdrawn teams last. Reads only what the
 * rows call for; none → no query.
 */
export async function loadLeagueTableNotes(
  tournamentId: string,
  rows: readonly TableNoteRow[],
  upToRound?: number,
  /** `Tournament.leagueWithdrawnLast` when the caller has read it (else read here, when a row is withdrawn). */
  withdrawnLast?: boolean,
  /** The table's captain reports awaiting approval (`TeamStandingsResult.reportCounts`, Phase 5 review M1). */
  reports?: TableReportCounts,
): Promise<LeagueTableNote[]> {
  const withdrawn = rows.some((r) => r.withdrawn);
  if (!withdrawn && !rows.some(rowHasDeduction)) return reports ? leagueTableNotes(rows, [], { reports, upToRound }) : [];
  const [tournament, penalties] = await Promise.all([
    withdrawn && withdrawnLast === undefined
      ? db.tournament.findUnique({ where: { id: tournamentId }, select: { leagueWithdrawnLast: true } })
      : { leagueWithdrawnLast: withdrawnLast === true },
    rows.some((r) => r.penalty) ? loadTeamPenalties(tournamentId) : [],
  ]);
  return leagueTableNotes(rows, penalties, { withdrawnLast: tournament?.leagueWithdrawnLast === true, upToRound, reports });
}
