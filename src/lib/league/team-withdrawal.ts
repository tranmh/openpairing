/**
 * A team withdrawn during the season (league WTO port, phase 5; SVW WTO
 * § 8 (2) S. 4–6, verbatim in docs/plans/league-wto-rules.md):
 *
 *   "Sofern … die Mannschaft bei einem Rundenturnier nach dem Beginn der
 *   Spiele zurück- oder nicht mehr antreten, werden die … Mannschaftskämpfe
 *   gestrichen und nicht gewertet, wenn weniger als 50% der …
 *   Mannschaftskämpfe regulär beendet wurden. Die DWZ-Auswertung bleibt
 *   hiervon unberührt. Wenn mindestens 50% … regulär beendet wurden, werden
 *   die nicht gespielten oder nicht beendeten … Mannschaftskämpfe als
 *   kampflos verloren (Partieresultat jeweils -:+) und für die Gegenpartei
 *   als kampflos gewonnen (Partieresultat jeweils +:-) gewertet."
 *
 * Pure: the decision, the writes of the forfeit treatment, what a
 * reinstatement undoes. The loader and the `tx` writers are
 * `team-withdrawal-apply.ts`; the team PATCH reads, locks, blocks and audits.
 *
 * - **One count** (`withdrawalTally`, src/lib/tiebreak/withdrawal.ts): the
 *   matches regularly finished (`matchRegularlyFinished`: a game played at
 *   the board — a match won or lost by forfeit as a whole is not "regulär
 *   beendet"), up to the round the director named as the withdrawal, of the
 *   planned matches. The threshold is the division's
 *   `leagueStrikeWithdrawnPercent` (the SVW preset: 50; null = § 8 (2) off).
 *   The strike of every table (`loadStruckTeamIds`) reads the same count, so
 *   the block names exactly what the tables then show.
 * - **Struck** (below the threshold): nothing is written. Its matches are
 *   struck in every table and never hold a round open (struck-matches.ts).
 * - **Forfeit rest** (at or above): every match of the team not decided yet
 *   by its boards or report (`isMatchDecided` as in a round under way — a
 *   round completed over a struck match does not decide it) is scored lost by forfeit — each board a forfeit win
 *   for the opponent. A board without a result gets the forfeit as its
 *   result; a board played at the board in a match not finished keeps the
 *   played result (DWZ) and gets the forfeit as its official score ("nicht
 *   beendet … Partieresultat jeweils -:+"); a board the director gave an
 *   official score keeps it. A lineup division builds the boards from the
 *   opponent's lineup where the withdrawn side has none (the one-seat board
 *   `buildMatchBoards` writes for an empty seat); with no lineup on either
 *   side no board can be seated and the match is scored by its score alone.
 *   Every row written is flagged (`withdrawalForfeit`), the report set
 *   APPROVED by rule (no user).
 * - Round robin only ("bei einem Rundenturnier": `withdrawalTreatmentApplies`,
 *   RR_TEAM). A team Swiss pairs round by round (a withdrawn team is not
 *   paired again; the strike keeps applying to its table as before); a team
 *   knockout's bracket advances the opponent. Both keep today's behaviour.
 */
import type { GameResult } from "@/generated/prisma/client";
import { isRoundRobinSystem, isTeamSystem } from "@/lib/tournament-types";
import {
  belowStrikeThreshold,
  strikeThresholdOn,
  withdrawalTally,
  type TeamStrikeMatch,
  type WithdrawalTally,
} from "@/lib/tiebreak/withdrawal";
import { isMatchDecided } from "./match-decided";

export type WithdrawalTreatment = "STRUCK" | "FORFEIT_REST";

/** Whether § 8 (2) applies to a tournament type: a team round robin (RR_TEAM). */
export function withdrawalTreatmentApplies(type: string): boolean {
  return isTeamSystem(type) && isRoundRobinSystem(type);
}

export interface WithdrawalDecision extends WithdrawalTally {
  treatment: WithdrawalTreatment;
  thresholdPercent: number;
}

/**
 * The § 8 (2) decision for `teamId` over its matches (as the strike reads
 * them), or null: the rule off (no threshold), not a round robin, or no
 * match against another team yet (nothing to strike or score).
 */
export function decideWithdrawal(input: {
  teamId: string;
  type: string;
  thresholdPercent: number | null | undefined;
  matches: readonly TeamStrikeMatch[];
  plannedMatches?: number;
  withdrawnAfterRound?: number | null;
}): WithdrawalDecision | null {
  const { thresholdPercent } = input;
  if (!strikeThresholdOn(thresholdPercent) || !withdrawalTreatmentApplies(input.type)) return null;
  const tally = withdrawalTally(input.teamId, input.matches, {
    plannedMatches: input.plannedMatches,
    withdrawnAfterRound: input.withdrawnAfterRound,
  });
  if (tally.existing === 0) return null;
  const treatment: WithdrawalTreatment = belowStrikeThreshold(tally, thresholdPercent) ? "STRUCK" : "FORFEIT_REST";
  return { ...tally, treatment, thresholdPercent };
}

// ─── The forfeit rest ────────────────────────────────────────────────────

/** One board of a match as the treatment reads it. */
export interface WithdrawalBoard {
  id: string;
  result: GameResult | string;
  officialResult: GameResult | string | null;
  blackPlayerId: string | null;
  /** The withdrawn team's player sits white (resolved by the loader: `whiteIsHome`, else the rosters). */
  withdrawnIsWhite: boolean;
  withdrawalForfeit: boolean;
}

/** One match (a bye: `opponentId` null) of the withdrawn team. */
export interface WithdrawalMatch {
  id: string;
  roundId: string;
  roundNumber: number;
  roundStatus: string;
  /** The withdrawn team plays at home. */
  withdrawnIsHome: boolean;
  opponentId: string | null;
  homeScore: number;
  awayScore: number;
  reportStatus: string | null;
  approvedById: string | null;
  withdrawalForfeit: boolean;
  boards: readonly WithdrawalBoard[];
  /** A lineup division: the withdrawn side / the opponent have a lineup (with players) in. */
  lineups?: { withdrawn: boolean; opponent: boolean };
}

/** The forfeit loss of the withdrawn team on a board: the other side wins by forfeit. */
export function forfeitLossResult(withdrawnIsWhite: boolean): GameResult {
  return withdrawnIsWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT";
}

/** A board the treatment writes: its result, or its official score over a game played at the board. */
export interface BoardForfeitWrite {
  boardPairingId: string;
  column: "result" | "officialResult";
  value: GameResult;
}

export type MatchForfeitWrite =
  | { kind: "boards"; matchId: string; roundId: string; roundNumber: number; boards: BoardForfeitWrite[] }
  /** A lineup division: the boards are built from the opponent's lineup (one-seat forfeit boards). */
  | { kind: "build"; matchId: string; roundId: string; roundNumber: number }
  /** No board can be seated: the match is scored by its score alone. */
  | { kind: "score"; matchId: string; roundId: string; roundNumber: number; homeScore: number; awayScore: number };

/** What a board becomes: a write, or nothing (already the opponent's forfeit win, or the director's official score). */
function boardWrite(b: WithdrawalBoard): BoardForfeitWrite | null {
  const value = forfeitLossResult(b.withdrawnIsWhite);
  if (b.officialResult !== null) return null;
  if (b.result === value) return null;
  // A one-seat board (`buildMatchBoards`' empty seat): only the seated side's
  // player is there. The opponent's: already its forfeit win. The withdrawn
  // team's: its generated forfeit win becomes the loss (its result).
  if (b.blackPlayerId === null) return b.withdrawnIsWhite ? { boardPairingId: b.id, column: "result", value } : null;
  if (b.result === "NOT_PLAYED") return { boardPairingId: b.id, column: "result", value };
  // A game played (or a forfeit entered) in a match not finished: the
  // played result stays (DWZ), the official score is the forfeit.
  return { boardPairingId: b.id, column: "officialResult", value };
}

/**
 * The writes of the forfeit treatment: every match of the team against
 * another team that is not decided by its boards or report (`isMatchDecided`
 * as if its round were under way) and not written already. `boardCount` scores a match without boards.
 */
export function planWithdrawalForfeits(
  matches: readonly WithdrawalMatch[],
  opts: { boardCount: number; lineupDivision: boolean },
): MatchForfeitWrite[] {
  const out: MatchForfeitWrite[] = [];
  for (const m of matches) {
    if (m.opponentId === null || m.withdrawalForfeit) continue;
    // Decided by its own boards or report — not by its round's status: a
    // round completed while the team's match was struck (or force-completed
    // over it) still holds a match never played, which the forfeit rest
    // scores when the treatment flips (a corrected withdrawal round).
    if (isMatchDecided({ boardPairings: m.boards, reportStatus: m.reportStatus }, "IN_PROGRESS")) continue;
    const base = { matchId: m.id, roundId: m.roundId, roundNumber: m.roundNumber };
    if (m.boards.length > 0) {
      const boards = m.boards.map(boardWrite).filter((w): w is BoardForfeitWrite => w !== null);
      out.push({ kind: "boards", ...base, boards });
      continue;
    }
    if (opts.lineupDivision && m.lineups?.opponent) {
      out.push({ kind: "build", ...base });
      continue;
    }
    const won = Math.max(opts.boardCount, 0);
    out.push({ kind: "score", ...base, homeScore: m.withdrawnIsHome ? 0 : won, awayScore: m.withdrawnIsHome ? won : 0 });
  }
  return out;
}

/** "R3: A – B, R5: C – A": the matches a block names. */
export function withdrawalMatchList(
  writes: readonly { matchId: string; roundNumber: number }[],
  names: ReadonlyMap<string, string>,
): string {
  return writes.map((w) => `${w.roundNumber}: ${names.get(w.matchId) ?? ""}`).join(", ");
}

// ─── Reinstatement ──────────────────────────────────────────────────────

/** A flagged board's reset: the value it goes back to. */
export interface BoardReset {
  boardPairingId: string;
  column: "result" | "officialResult";
  /** `result`: NOT_PLAYED, or the withdrawn team's generated one-seat forfeit win; `officialResult`: null. */
  value: GameResult | null;
}

export interface MatchReversal {
  matchId: string;
  roundId: string;
  roundNumber: number;
  /** Delete every board (they were built from the opponent's lineup). */
  deleteBoards: boolean;
  resets: BoardReset[];
  /** Boards changed since (kept; their flag is cleared). */
  changed: string[];
  /** A match scored by its score alone: back to 0–0 (null = not such a match, or changed since). */
  resetScore: boolean;
  /** The report written by rule goes back to OPEN. */
  reopenReport: boolean;
}

export interface WithdrawalReversal {
  matches: MatchReversal[];
  /** Rounds of the matches changed since the treatment wrote them (the block names them). */
  changedRounds: number[];
  /** Whether anything at all is undone (a team without flags: nothing). */
  any: boolean;
}

/** What the forfeit treatment wrote on a board, read back from its flag. */
function flaggedColumn(b: WithdrawalBoard): "result" | "officialResult" {
  const value = forfeitLossResult(b.withdrawnIsWhite);
  return b.officialResult === value && b.result !== value ? "officialResult" : "result";
}

/** Whether a flagged board still holds what the treatment wrote (no result entered over it, no official score added). */
export function flaggedBoardUntouched(b: WithdrawalBoard): boolean {
  const value = forfeitLossResult(b.withdrawnIsWhite);
  if (flaggedColumn(b) === "officialResult") return b.officialResult === value;
  return b.result === value && b.officialResult === null;
}

/**
 * What reinstating the team undoes: exactly what the forfeit treatment wrote
 * (`withdrawalForfeit` rows) — only while untouched; a board changed since
 * keeps its result (its flag is cleared), a match whose score changed keeps
 * it. A match built from the opponent's lineup loses its boards again (it
 * waits for the withdrawn side's lineup), unless one of them changed.
 */
export function planWithdrawalReversal(matches: readonly WithdrawalMatch[]): WithdrawalReversal {
  const out: MatchReversal[] = [];
  const changedRounds = new Set<number>();
  for (const m of matches) {
    if (!m.withdrawalForfeit && !m.boards.some((b) => b.withdrawalForfeit)) continue;
    const flagged = m.boards.filter((b) => b.withdrawalForfeit);
    const changed = flagged.filter((b) => !flaggedBoardUntouched(b)).map((b) => b.id);
    const built =
      m.lineups !== undefined && !m.lineups.withdrawn && m.boards.length > 0 && m.boards.every((b) => b.withdrawalForfeit);
    const deleteBoards = built && changed.length === 0;
    const resets: BoardReset[] = deleteBoards
      ? []
      : flagged
          .filter((b) => !changed.includes(b.id))
          .map((b) => {
            const column = flaggedColumn(b);
            if (column === "officialResult") return { boardPairingId: b.id, column, value: null };
            // A one-seat board of the withdrawn team was its generated forfeit win.
            return { boardPairingId: b.id, column, value: b.blackPlayerId === null ? "WHITE_WIN_FORFEIT" : "NOT_PLAYED" };
          });
    const won = Math.max(m.homeScore, m.awayScore);
    const scoreUntouched =
      m.boards.length === 0 && (m.withdrawnIsHome ? m.homeScore === 0 && m.awayScore === won : m.awayScore === 0 && m.homeScore === won);
    const scoreChanged = m.withdrawalForfeit && m.boards.length === 0 && !scoreUntouched;
    if (changed.length > 0 || scoreChanged) changedRounds.add(m.roundNumber);
    // The report approved by rule goes back to OPEN once anything the rule
    // wrote is undone (the match is open again); a match kept whole (every
    // board changed since, or its score) keeps it.
    const resetScore = m.withdrawalForfeit && m.boards.length === 0 && scoreUntouched;
    const reopenReport =
      (resets.length > 0 || deleteBoards || resetScore) && m.reportStatus === "APPROVED" && m.approvedById === null;
    out.push({
      matchId: m.id,
      roundId: m.roundId,
      roundNumber: m.roundNumber,
      deleteBoards,
      resets,
      changed,
      resetScore,
      reopenReport,
    });
  }
  return { matches: out, changedRounds: [...changedRounds].sort((a, b) => a - b), any: out.length > 0 };
}
