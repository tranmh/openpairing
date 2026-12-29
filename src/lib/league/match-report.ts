/**
 * The match report of a league match (docs/plans/team-leagues.md, Phase 5):
 * who may enter a match's results, confirm or dispute them, and approve them.
 * Pure: no imports from Prisma or the database (the captain page imports it
 * on the client to show what the user may do).
 *
 *            enter (captain A)             confirm (captain B)
 *   OPEN ─────────────────────▶ ENTERED ─────────────────────▶ CONFIRMED
 *    │                           │  ▲ enter again (A, a correction)     │
 *    │                           │  └──┘                                │
 *    │                           └── dispute (B) ──▶ DISPUTED           │
 *    │                                                  │               │
 *    └──── the director: enter / correct / approve ─────┴───────────────┴──▶ APPROVED
 *
 * - **Who enters** is a division setting (`Tournament.leagueReportEntrySide`):
 *   `EITHER` captain (the column default) or `HOME` only (SVW WTO § 13 (1) e,
 *   the SVW preset, the default of a league division since the WTO port).
 * - **Who decides** (`Tournament.leagueReportMode`, league WTO port phases 1
 *   and 4; `facts.mode`):
 *   - `CONFIRM` — the flow above: the entry (ENTERED) waits for the other
 *     side, who confirms (CONFIRMED) or disputes (DISPUTED);
 *   - `DIRECT` (the WTO's default, SVW WTO § 13 (1) e: the home captain
 *     reports the result and it stands) — a captain's complete entry is
 *     CONFIRMED **by rule** at once (`confirmedById` null: nobody confirmed
 *     it; the trail says "by rule"), so it counts and does not hold the round;
 *     the other side may still dispute it (DISPUTED, which holds the round
 *     again) — also once the round is completed (`disputeOnCompletedRound`:
 *     the dispute does not reopen the round, the director decides); the
 *     entering side may correct it while nobody answered it; there is nothing
 *     to confirm (REPORT_COUNTS_AS_REPORTED);
 *   - `DIRECTOR` — the entry stays ENTERED until the director approves it;
 *     the other side cannot confirm it (REPORT_DIRECTOR_APPROVES) but may
 *     dispute it.
 *   The side that entered is
 *   `reportedSide`; only the *other* side confirms or disputes — nobody
 *   confirms their own entry (REPORT_OWN_ENTRY). While the entry waits for the
 *   other side, the entering side may correct it (enter again); the other side
 *   may not enter over it (REPORT_AWAITS_YOUR_ANSWER).
 * - **Captain and deputy** act; a mail recipient only receives mails
 *   (REPORT_ROLE). Once confirmed, disputed or approved only the director
 *   changes the report (REPORT_LOCKED).
 * - **The director** has the final say at every state: approving (with or
 *   without corrections), entering or correcting results (straight to
 *   APPROVED, from any state), setting the official score of a board
 *   (`officialResult`; the status stays). A director never confirms or
 *   disputes (REPORT_DIRECTOR_DECIDES).
 * - **The entry window** (`leagueEntryWindowHours`, hours after the match's
 *   scheduled start): a captain's entry after it is flagged (`reportLate`),
 *   never refused (`isLateEntry`).
 * - A captain's entry must decide every board (REPORT_INCOMPLETE); a bye has
 *   no report (REPORT_NOT_A_MATCH); a match whose boards wait for the lineups
 *   has nothing to report yet (REPORT_NO_BOARDS).
 *
 * When a report counts (`reportDecidesMatch`, match-decided.ts): a match
 * played at the boards counts from its entry — the results are the boards,
 * written through the result entry (`enterTeamResultsTx`) like a director's;
 * the report status decides a match its boards cannot (no board between two
 * players: a no-show) from CONFIRMED (both sides agree) or APPROVED. A dispute
 * never changes a table by itself: the entered results stand until the
 * director decides (approves, corrects or resolves the board disputes).
 *
 * What the public sees (`reportReleased`): a match without a captain report
 * (OPEN) and an approved one always; an entered, confirmed or disputed one
 * only when the division releases results before approval
 * (`leagueReleaseResults`, default on, marked unconfirmed).
 */

import { reportAwaitsApproval, reportVisibility } from "./match-decided";

export type ReportStatus = "OPEN" | "ENTERED" | "CONFIRMED" | "DISPUTED" | "APPROVED";
export type ReportSide = "HOME" | "AWAY";
export type ReportEntrySide = "EITHER" | "HOME";
/** Who decides a captain's entry (`Tournament.leagueReportMode`). */
export type ReportMode = "DIRECT" | "CONFIRM" | "DIRECTOR";
export const REPORT_MODES = ["DIRECT", "CONFIRM", "DIRECTOR"] as const satisfies readonly ReportMode[];
export type TeamOfficialRoleName = "CAPTAIN" | "DEPUTY" | "MAIL_RECIPIENT";

export const REPORT_STATUSES = ["OPEN", "ENTERED", "CONFIRMED", "DISPUTED", "APPROVED"] as const satisfies readonly ReportStatus[];

/** Who acts on a report. */
export type ReportActor =
  | { kind: "director" }
  /** `userId`: who acts — a user official of both teams still never confirms the entry they made. */
  | { kind: "teamOfficial"; side: ReportSide; role: TeamOfficialRoleName; userId?: string | null };

/**
 * - `enter`: results entered (a captain's report, or the director's own entry
 *   through the rounds PATCH / the report route).
 * - `confirm` / `dispute`: the other side's answer to an entry.
 * - `approve`: the director approves the report as it stands (corrections may
 *   come with it: they are an `enter` by the director, which approves too).
 * - `official`: the director sets / clears the official score of boards.
 */
export type ReportAction = "enter" | "confirm" | "dispute" | "approve" | "official";
export const REPORT_ACTIONS = ["enter", "confirm", "dispute", "approve", "official"] as const satisfies readonly ReportAction[];

/** The refusal codes, translated under `leagueApi.report.<code>`. */
export const REPORT_REFUSAL_CODES = [
  "REPORT_NOT_A_MATCH",
  "REPORT_NO_BOARDS",
  "REPORT_ROLE",
  "REPORT_HOME_ONLY",
  "REPORT_LOCKED",
  "REPORT_AWAITS_YOUR_ANSWER",
  "REPORT_OWN_ENTRY",
  "REPORT_NOTHING_ENTERED",
  "REPORT_INCOMPLETE",
  "REPORT_DIRECTOR_ONLY",
  "REPORT_DIRECTOR_DECIDES",
  "REPORT_RESULTS_BY_DIRECTOR",
  "REPORT_TIEBREAK_ROUND",
  "REPORT_COUNTS_AS_REPORTED",
  "REPORT_DIRECTOR_APPROVES",
] as const;
export type ReportRefusalCode = (typeof REPORT_REFUSAL_CODES)[number];

/** The report as stored on the match. */
export interface ReportState {
  status: ReportStatus;
  reportedSide: ReportSide | null;
  /** Who entered the report (a user id), if known. */
  reportedById?: string | null;
  /**
   * Who confirmed it (a user id). A CONFIRMED report without one was
   * confirmed by rule (DIRECT mode): the other side has not answered it yet.
   * Absent = unknown (read as answered).
   */
  confirmedById?: string | null;
}

/** A CONFIRMED report nobody confirmed: the DIRECT mode's entry, standing by rule. */
export function confirmedByRule(state: ReportState): boolean {
  return state.status === "CONFIRMED" && state.confirmedById === null;
}

/** The facts of the match a decision reads. */
export interface ReportMatchFacts {
  /** The division's entry setting. */
  entrySide: ReportEntrySide;
  /** The division's report mode (`leagueReportMode`). */
  mode: ReportMode;
  /** A bye (no away team). */
  isBye: boolean;
  /** The match has boards (built from its lineups, or seated). */
  hasBoards: boolean;
  /**
   * Every board of the match has a result after this action's write (`enter`)
   * or as it stands (`approve`).
   */
  complete: boolean;
  /**
   * A board between two players already carries a result as the match stands
   * (before this action's write). Read only for a captain's entry on an OPEN
   * report: such results came from outside the workflow (Phase 5 review M2).
   */
  resultsEntered?: boolean;
  /** The match is in a knockout tiebreak sub-round (`Round.koTiebreakStage`): no captain report (review m1). */
  tiebreakRound?: boolean;
}

export type ReportDecision =
  | { ok: true; status: ReportStatus; reportedSide: ReportSide | null; writesResults: boolean }
  | { ok: false; code: ReportRefusalCode };

const refuse = (code: ReportRefusalCode): ReportDecision => ({ ok: false, code });

/** The decision of `action` by `actor` on a match in `state` (see the module comment). */
export function reportTransition(
  state: ReportState,
  facts: ReportMatchFacts,
  action: ReportAction,
  actor: ReportActor,
): ReportDecision {
  if (facts.isBye) return refuse("REPORT_NOT_A_MATCH");
  if (actor.kind === "director") return directorTransition(state, facts, action);
  if (actor.role === "MAIL_RECIPIENT") return refuse("REPORT_ROLE");
  if (facts.tiebreakRound === true) return refuse("REPORT_TIEBREAK_ROUND");
  if (!facts.hasBoards) return refuse("REPORT_NO_BOARDS");
  // DIRECT: an entry confirmed by rule still awaits the other side's answer
  // (a dispute) and may be corrected by its own side meanwhile.
  const standing = facts.mode === "DIRECT" && confirmedByRule(state);
  switch (action) {
    case "enter":
      if (facts.entrySide === "HOME" && actor.side === "AWAY") return refuse("REPORT_HOME_ONLY");
      if (state.status === "OPEN" && facts.resultsEntered === true) return refuse("REPORT_RESULTS_BY_DIRECTOR");
      if (state.status === "OPEN" || ((state.status === "ENTERED" || standing) && state.reportedSide === actor.side)) {
        if (!facts.complete) return refuse("REPORT_INCOMPLETE");
        // DIRECT: the entry stands at once (§ 13 (1) e).
        return { ok: true, status: facts.mode === "DIRECT" ? "CONFIRMED" : "ENTERED", reportedSide: actor.side, writesResults: true };
      }
      if (state.status === "ENTERED" || standing) return refuse("REPORT_AWAITS_YOUR_ANSWER");
      return refuse("REPORT_LOCKED");
    case "confirm":
    case "dispute":
      if (state.status === "OPEN") return refuse("REPORT_NOTHING_ENTERED");
      if (state.status !== "ENTERED" && !standing) return refuse("REPORT_LOCKED");
      if (state.reportedSide === actor.side) return refuse("REPORT_OWN_ENTRY");
      if (actor.userId && state.reportedById === actor.userId) return refuse("REPORT_OWN_ENTRY");
      if (action === "confirm") {
        // Nothing to confirm: the entry stands (DIRECT) or the director approves it (DIRECTOR).
        if (standing) return refuse("REPORT_COUNTS_AS_REPORTED");
        if (facts.mode === "DIRECTOR") return refuse("REPORT_DIRECTOR_APPROVES");
      }
      return {
        ok: true,
        status: action === "confirm" ? "CONFIRMED" : "DISPUTED",
        reportedSide: state.reportedSide,
        writesResults: false,
      };
    case "approve":
    case "official":
      return refuse("REPORT_DIRECTOR_ONLY");
  }
}

function directorTransition(state: ReportState, facts: ReportMatchFacts, action: ReportAction): ReportDecision {
  switch (action) {
    case "enter":
      // The director's own entry or correction: approved at once, from any state.
      return { ok: true, status: "APPROVED", reportedSide: state.reportedSide, writesResults: true };
    case "approve":
      if (!facts.hasBoards || !facts.complete) return refuse("REPORT_INCOMPLETE");
      return { ok: true, status: "APPROVED", reportedSide: state.reportedSide, writesResults: false };
    case "official":
      if (!facts.hasBoards) return refuse("REPORT_NO_BOARDS");
      return { ok: true, status: state.status, reportedSide: state.reportedSide, writesResults: false };
    case "confirm":
    case "dispute":
      return refuse("REPORT_DIRECTOR_DECIDES");
  }
}

/**
 * The columns a decided transition writes on the match (`TeamPairing`), for
 * `userId` at `now`. A captain's entry restarts the report (confirmation and
 * approval cleared; `late` is this entry's flag, kept once set); a
 * confirmation stamps the confirmer; an approval (and a director's entry)
 * stamps the approver; a dispute and an official score only change the status
 * (an official score not even that).
 */
export function reportColumns(
  before: ReportState & { reportLate: boolean },
  action: ReportAction,
  actor: ReportActor,
  decision: Extract<ReportDecision, { ok: true }>,
  input: { userId: string | null; now: Date; late?: boolean },
): {
  reportStatus: ReportStatus;
  reportedById?: string | null;
  reportedSide?: ReportSide | null;
  reportedAt?: Date | null;
  reportLate?: boolean;
  confirmedById?: string | null;
  confirmedAt?: Date | null;
  approvedById?: string | null;
  approvedAt?: Date | null;
} {
  const { userId, now } = input;
  if (actor.kind === "teamOfficial" && action === "enter") {
    const sameEntry = (before.status === "ENTERED" || confirmedByRule(before)) && before.reportedSide === actor.side;
    return {
      reportStatus: decision.status,
      reportedById: userId,
      reportedSide: actor.side,
      reportedAt: now,
      reportLate: (sameEntry && before.reportLate) || input.late === true,
      // DIRECT: confirmed by rule — when, but by nobody (never a faked user).
      confirmedById: null,
      confirmedAt: decision.status === "CONFIRMED" ? now : null,
      approvedById: null,
      approvedAt: null,
    };
  }
  if (actor.kind === "teamOfficial" && action === "dispute") {
    // A dispute of an entry confirmed by rule takes its confirmation back.
    return { reportStatus: decision.status, confirmedById: null, confirmedAt: null };
  }
  if (action === "confirm") return { reportStatus: decision.status, confirmedById: userId, confirmedAt: now };
  if (actor.kind === "director" && (action === "enter" || action === "approve")) {
    return { reportStatus: decision.status, approvedById: userId, approvedAt: now };
  }
  return { reportStatus: decision.status };
}

/**
 * Whether a captain's entry at `now` is after the division's entry window:
 * `windowHours` hours after the match's scheduled start. No window or no
 * date: never late.
 */
export function isLateEntry(scheduledAt: Date | null, windowHours: number | null, now: Date): boolean {
  if (windowHours === null || scheduledAt === null) return false;
  return now.getTime() > scheduledAt.getTime() + windowHours * 60 * 60 * 1000;
}

/**
 * Whether the public sees a match's results (the release flag of the
 * division, `leagueReleaseResults`): no captain report (OPEN) and approved
 * always; entered, confirmed or disputed only with the flag on. The same rule
 * as `reportVisibility` (match-decided.ts) on a public view: not `held`.
 */
export function reportReleased(status: ReportStatus | string | null | undefined, releaseResults: boolean): boolean {
  return reportVisibility(status, { publicView: true, releaseResults }) !== "held";
}

export { reportAwaitsApproval };

/**
 * Whether a captain sees the other side's lineup (Phase 5 review M4): once
 * the boards are built (both lineups in, neither waiting for the director),
 * or — when the division releases lineups (`leagueReleaseLineups`) — once
 * both sides have submitted, even while one waits for the director. Never
 * before the captain's own lineup is in: the release flag cannot be used to
 * see the opponent's lineup first and answer it.
 */
export function opponentLineupVisible(input: {
  releaseLineups: boolean;
  boardsBuilt: boolean;
  ownSubmitted: boolean;
  opponentSubmitted: boolean;
}): boolean {
  if (input.boardsBuilt) return true;
  return input.releaseLineups && input.ownSubmitted && input.opponentSubmitted;
}

/**
 * Whether a team official may submit or change the own lineup (Phase 5
 * review M4): not once both lineups are in — then each side may have seen
 * the other's (`opponentLineupVisible`), so only the director changes a
 * lineup (the director's lineup dialog). The second side's first lineup is
 * always allowed: it was submitted without seeing the first.
 */
export function captainMayChangeLineup(input: { ownSubmitted: boolean; opponentSubmitted: boolean }): boolean {
  return !(input.ownSubmitted && input.opponentSubmitted);
}

/**
 * Whether a board between two players carries a result (`resultsEntered` of
 * `ReportMatchFacts`): the boards as they stand.
 */
export function boardsHaveResults(boards: readonly { result: string; blackPlayerId: string | null }[]): boolean {
  return boards.some((b) => b.blackPlayerId !== null && b.result !== "NOT_PLAYED");
}

/**
 * What `actor` may do on the match now: the actions `reportTransition` would
 * accept (the captain page's buttons). `roundCompleted`: a completed round
 * takes no captain step but the dispute of an entry standing by rule
 * (`disputeOnCompletedRound`).
 */
export function allowedReportActions(
  state: ReportState,
  facts: Omit<ReportMatchFacts, "complete">,
  actor: ReportActor,
  options: { roundCompleted?: boolean } = {},
): ReportAction[] {
  return REPORT_ACTIONS.filter(
    (a) =>
      reportTransition(state, { ...facts, complete: true }, a, actor).ok &&
      (options.roundCompleted !== true || disputeOnCompletedRound(state, facts.mode, a)),
  );
}

/**
 * Whether a captain's step is taken on a completed round (league WTO port,
 * phase 4): only the dispute of an entry standing by rule in DIRECT mode —
 * the result counted at once and may have completed the round, the other
 * side keeps its right to dispute it. The round is not reopened by it.
 */
export function disputeOnCompletedRound(state: ReportState, mode: ReportMode, action: ReportAction): boolean {
  return action === "dispute" && mode === "DIRECT" && confirmedByRule(state);
}
