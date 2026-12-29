/**
 * When a team match is decided (docs/plans/team-leagues.md, Phase 3; review
 * finding 1): the ONE predicate behind every league surface that asks "does
 * this match count yet" — the tables of a league round robin
 * (`playedRoundsOf`, `hasPlayedMatch`), the final table (`isFinalTable`), the
 * strike rule and the withdrawal cutoffs, the postponement routes (a decided
 * match cannot be postponed), the fixture lists' `decided` flag, the withdraw
 * dialog's suggested round and the pairing view's "Postpone" button.
 *
 * - A match of a COMPLETED round is decided, whatever its boards show.
 * - In a round not completed, a match counts once it was played: at least one
 *   board between two players, and no board still NOT_PLAYED.
 * - A match without such a board — no board rows at all (neither side could
 *   staff one) or only the forfeit boards `buildMatchBoards` writes for a team
 *   short of players — is NOT decided before its round is completed. Those
 *   rows exist from the moment the schedule is generated (a league writes the
 *   season's schedule before the squads are in), so they prove nothing about
 *   the match having taken place.
 * - The match report (Phase 5, `TeamPairing.reportStatus`,
 *   src/lib/league/match-report.ts) decides a match its boards cannot: a report
 *   CONFIRMED by the other side or APPROVED by the director counts, whatever
 *   its boards show (a no-show reported and agreed). ENTERED and DISPUTED add
 *   nothing: a played match already counts from its boards, which the entry
 *   wrote; a dispute never changes the table by itself. `reportDecidesMatch`
 *   is the one place that reads the status; a caller that does not select
 *   `reportStatus` reads the boards alone.
 *
 * Byes are not matches: `isMatchDecided` is about two teams. Pure, no imports
 * (the pairing view imports it on the client).
 */

/** The round statuses (`RoundStatus`) as strings: the client has no Prisma enum. */
export type DecidedRoundStatus = "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED" | (string & {});

export interface DecidableBoard {
  result: string;
  /** Null: a board only one side could staff (or a bye board). */
  blackPlayerId: string | null;
}

export interface DecidableMatch {
  boardPairings: readonly DecidableBoard[];
  /**
   * The match report's status (`TeamPairing.reportStatus`, Phase 5). Absent =
   * the caller does not read it: the boards alone decide.
   */
  reportStatus?: string | null;
}

/**
 * Whether the match report decides the match on its own: CONFIRMED (the
 * other side agreed with the entry) or APPROVED (the director). See the
 * module comment; the workflow is src/lib/league/match-report.ts.
 */
export function reportDecidesMatch(match: DecidableMatch): boolean {
  return match.reportStatus === "CONFIRMED" || match.reportStatus === "APPROVED";
}

/**
 * The report statuses of a captain report the director has not approved yet:
 * the one definition (final review) — `reportAwaitsApproval`, the Prisma
 * filters (`held-results.ts`, the bracket hold-back) and the rankings SQL
 * (`AWAITING_APPROVAL_SQL`) all read it.
 */
export const AWAITING_APPROVAL_STATUSES = ["ENTERED", "CONFIRMED", "DISPUTED"] as const;

/** `AWAITING_APPROVAL_STATUSES` as an SQL list of literals (`'ENTERED','CONFIRMED','DISPUTED'`). */
export const AWAITING_APPROVAL_SQL = AWAITING_APPROVAL_STATUSES.map((s) => `'${s}'`).join(",");

/** A captain report the director has not approved yet (ENTERED, CONFIRMED, DISPUTED). */
export function reportAwaitsApproval(status: string | null | undefined): boolean {
  return (AWAITING_APPROVAL_STATUSES as readonly (string | null | undefined)[]).includes(status);
}

/**
 * Phase 5 review M1 — a captain's entry that the other side has not
 * answered (ENTERED) or has disputed (DISPUTED) is an OPEN match for the
 * round-status rules: it never completes a round (so it never completes the
 * tournament, never lets the next Swiss round be paired, never announces the
 * next round). A CONFIRMED report (both sides agree) and an APPROVED one do
 * not hold the round. Counted like `matchAwaitsLineups` into
 * `TeamRoundOpenMatches` (src/lib/results/round-status.ts) by every team
 * result writer. League mode only (the statuses exist only there).
 */
export function matchAwaitsReport(
  match: { awayTeamId: string | null; reportStatus?: string | null },
  lineupDivision: boolean,
): boolean {
  return lineupDivision && match.awayTeamId !== null && (match.reportStatus === "ENTERED" || match.reportStatus === "DISPUTED");
}

/** `matchAwaitsReport` as a Prisma `TeamPairingWhereInput` (the same rule). */
export const MATCH_AWAITING_REPORT_WHERE = {
  awayTeamId: { not: null as null },
  reportStatus: { in: ["ENTERED" as const, "DISPUTED" as const] },
};

/**
 * Who looks at a match's results (Phase 5 review M1): a public surface of a
 * division (`publicView`) and the division's release flag
 * (`leagueReleaseResults`). The dashboard is not public: it always sees the
 * entered results.
 */
export interface ResultView {
  publicView: boolean;
  releaseResults: boolean;
}

/** The dashboard's view: every entered result, unconfirmed ones marked. */
export const DIRECTOR_VIEW: ResultView = { publicView: false, releaseResults: true };

/**
 * How a match's results are shown to `view` (the ONE rule of every surface:
 * tables, pairings, kiosk, exports, push, fixtures):
 * - `shown`: no captain report (OPEN) or an approved one — the results as
 *   entered;
 * - `unconfirmed`: a captain report not approved yet (ENTERED, CONFIRMED,
 *   DISPUTED) shown and counted, but marked "unconfirmed" — the dashboard
 *   always, a public surface when the division releases results;
 * - `held`: the same report on a public surface of a division that does not
 *   release results before approval — not shown and not counted: the match
 *   is open there (`countsInTable`, the pairing views show no result).
 */
export type ReportVisibility = "shown" | "unconfirmed" | "held";

export function reportVisibility(status: string | null | undefined, view: ResultView): ReportVisibility {
  if (!reportAwaitsApproval(status)) return "shown";
  return view.publicView && !view.releaseResults ? "held" : "unconfirmed";
}

/**
 * Whether every board of a match has a result (and it has boards): the
 * report's "complete" — a director's entry is approved, a restored or pushed
 * report kept. Unlike `matchPlayedAtBoards` it needs no board between two
 * players: an all-forfeit match is complete but not played at the board.
 */
export function everyBoardHasResult(boards: readonly { result?: unknown }[]): boolean {
  return boards.length > 0 && boards.every((b) => b.result !== "NOT_PLAYED");
}

/** Whether a match was played at the board: one board between two players, none of them still open. */
export function matchPlayedAtBoards(boards: readonly DecidableBoard[]): boolean {
  let paired = false;
  for (const b of boards) {
    if (b.result === "NOT_PLAYED") return false;
    if (b.blackPlayerId !== null) paired = true;
  }
  return paired;
}

/** Whether a match of two teams is decided in a round of `roundStatus` (the rule in the module comment). */
export function isMatchDecided(match: DecidableMatch, roundStatus: DecidedRoundStatus): boolean {
  if (roundStatus === "COMPLETED") return true;
  if (reportDecidesMatch(match)) return true;
  return matchPlayedAtBoards(match.boardPairings);
}

/**
 * League mode (Phase 4 review finding M1): a match of a division in league
 * mode (`isLineupDivision`) that has no board rows is waiting for its
 * lineups — its boards are built only when both lineups are in. Such a match
 * is open: a round holding one is not complete (the team round-status rules
 * in src/lib/results/round-status.ts take the count), and forcing the round
 * complete names it (FORCE_COMPLETE_MISSING_LINEUPS) and decides it as a
 * double no-show (0–0, neither team at the board: both lose by forfeit,
 * `teamMatchUnplayed`). Two empty lineups (neither team came) also leave no
 * boards: that match, too, is decided only by the director forcing the round.
 *
 * Byes are not matches (`awayTeamId` null). Outside league mode a match
 * without boards is what `buildMatchBoards` leaves when neither side can
 * staff a board — a decided double no-show, as before.
 */
export function matchAwaitsLineups(
  match: { awayTeamId: string | null; boardPairings: readonly unknown[] },
  lineupDivision: boolean,
): boolean {
  return lineupDivision && match.awayTeamId !== null && match.boardPairings.length === 0;
}

/** `matchAwaitsLineups` as a Prisma `TeamPairingWhereInput` (the same rule; the loader is `loadMatchesAwaitingLineups`). */
export const MATCH_AWAITING_LINEUPS_WHERE = {
  awayTeamId: { not: null },
  boardPairings: { none: {} },
} as const;
