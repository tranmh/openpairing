// src/lib/tiebreak/withdrawal.ts
//
// What a withdrawn player (`Player.active === false`) keeps of the points that
// were not won at the board: byes (full / half / zero) and forfeits.
//
// The rule (FIDE / SwissChess practice): everything scored BEFORE the
// withdrawal stays — a forfeit win, a pairing-allocated bye, a late entrant's
// missed-round byes. Only rounds AFTER the withdrawal credit nothing unplayed
// (Altbach FINDING-22: the old rule dropped every bye / forfeit point of a
// withdrawn player, also the ones scored before, and only in the standings).
//
// The data records no "withdrawn after round N" (and `withdrawnAt` is neither
// set by every withdrawal path nor comparable with round timestamps after a
// restore or a test copy), so the round is derived from the player's rows:
//
// - Rounds paired one at a time (Swiss, knockout, rounds made by hand of those
//   systems): the generators never seat a withdrawn player, so every row of
//   theirs dates from before the withdrawal — every row counts.
// - Rounds of a schedule written in one go (round robin, WAM group phase):
//   the withdrawn player keeps rows in every round of the schedule. Their
//   last round "in the field" is the last one they appeared in — a game with
//   a result at the board or a forfeit win (they were present). A scheduled
//   bye after it is a round after the withdrawal and credits nothing.
// - Which round-robin rounds are such a schedule (open issues A18, owner's
//   decision 2026-12-13; when the data is ambiguous, full credit): only when
//   the round-robin mode in effect is not manual (`Tournament.rrMode`: a
//   stage carries no mode of its own, its rounds are paired in the
//   tournament's) AND the round is not made by hand (some row of it was not
//   placed by hand, `isManual` — the deletion policy's "made by hand"). A
//   manual round robin, the pre-filled round after a conversion (which sets
//   `rrMode: "manual"`) and a round made by hand are read like rounds paired
//   one at a time. A schedule generated in standard mode whose tournament
//   was switched to manual later keeps full credit (the safe side); a
//   tournament switched from manual to standard after pre-filled rounds were
//   kept as generated is the one case still read as a schedule (A18).
//
// `unplayedCreditCutoffs` turns that into one round number per withdrawn
// player ("unplayed results count through round N"); the standings context
// (`buildContext`), the progress table and the TRF writer all apply it through
// `creditsUnplayed`, so every surface shows the same total. The loader that
// reads the rounds for it is `withdrawal-cutoffs.ts`.
//
// Teams (open issues A14, owner's decision 2026-12-13): the same rule for a
// withdrawn team (`Team.active === false`), whose withdrawal moment is not
// recorded either. A team appeared in a match when a board of it was played
// at the board or its player won a board by forfeit against a seated
// opponent (a generated forfeit win facing an empty seat proves nothing); a
// bye, or a match it did not come to, is unplayed and after the cutoff credits
// the team neither match points nor board points (`teamUnplayedCreditCutoffs`,
// `teamMatchUnplayed`; applied by `buildTeamContext` and the team progress
// table). The rule itself runs once, over entrant rows (`CreditEntry`): the
// player and the team adapters only say who appeared and what was unplayed.
import type { GameResult } from "@/generated/prisma/client";
import {
  isRoundRobinSystem,
  isSystem,
  isTournamentType,
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
} from "@/lib/tournament-types";
import { isForfeit } from "./score";

/**
 * Result types that award points without an actual game being played:
 * byes (full / half / zero point) plus any forfeit result.
 */
export function isUnplayed(result: GameResult | string): boolean {
  return (
    result === "BYE" ||
    result === "HALF_POINT_BYE" ||
    result === "ZERO_POINT_BYE" ||
    isForfeit(result as GameResult)
  );
}

/** The columns of a round that name its system (all optional: a caller passes what it read). */
export interface ScheduledRoundShape {
  pairingSystem?: string | null;
  wamPhase?: string | null;
  /** The pairing system of the round's stage, when known. */
  stagePairingSystem?: string | null;
  /** Every row of the round was placed by hand (`isManual`); absent = not known, read as generated. */
  handMade?: boolean;
}

/** The tournament columns `isScheduledRound` reads. */
export interface ScheduleTournament {
  type: string | null | undefined;
  /** `Tournament.rrMode`; null / undefined = standard. Required, so no caller forgets to read it. */
  rrMode: string | null | undefined;
}

/**
 * Whether a round was written with a whole schedule, so a withdrawn player
 * still has rows in it after the withdrawal: a round of the round-robin family
 * or of the WAM group phase, not made by hand, and for a round robin not
 * paired in manual mode (the tournament's `rrMode`; open issues A18). The
 * round's own system decides (a round-robin stage of a Swiss tournament is
 * scheduled), then its stage's, then the tournament type — the order
 * `results/round-system.ts` uses.
 */
export function isScheduledRound(round: ScheduledRoundShape, tournament: ScheduleTournament): boolean {
  if (round.wamPhase && round.wamPhase !== "GROUP") return false;
  if (round.handMade) return false;
  const { type } = tournament;
  const system =
    round.pairingSystem ??
    round.stagePairingSystem ??
    (isTournamentType(type) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type] : null);
  if (isRoundRobinSystem(system)) return tournament.rrMode !== "manual";
  return isSystem(system, "WAM");
}

export interface CreditRound {
  roundNumber: number;
  /** Rows written with the whole schedule (see `isScheduledRound`). Absent = paired on its own. */
  scheduled?: boolean;
  pairings: readonly {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult | string;
  }[];
}

const PLAYED: ReadonlySet<string> = new Set(["WHITE_WIN", "DRAW", "BLACK_WIN"]);

/**
 * The board points a team won in games played at the board, by the played
 * result (`playedResult ?? result`): forfeits, byes and unplayed boards count
 * nothing. SVW WTO § 15 (6): the deduction keeps at least these.
 */
export function teamPlayedBoardPoints(match: TeamCreditMatch, isHome: boolean): number {
  let points = 0;
  for (const b of match.boardPairings) {
    const played = b.playedResult ?? b.result;
    if (b.blackPlayerId === null || !PLAYED.has(played)) continue;
    if (played === "DRAW") points += 0.5;
    else if (b.whiteIsHome === true || b.whiteIsHome === false) {
      const ownIsWhite = b.whiteIsHome === isHome;
      if (ownIsWhite === (played === "WHITE_WIN")) points += 1;
    }
  }
  return points;
}

// ─── The rule, over entrants (players or teams) ──────────────────────────────

/** One entrant's row in a round, as the cutoff rule reads it. */
export interface CreditEntry {
  /** A player id or a team id. */
  entrantId: string;
  /** At the board (see `appeared` / `teamAppeared`). */
  appeared: boolean;
  /** Its points were not won at the board: a bye, a forfeit, a match the team did not come to. */
  unplayed: boolean;
}

export interface EntrantCreditRound {
  roundNumber: number;
  /** Rows written with the whole schedule (see `isScheduledRound`). Absent = paired on its own. */
  scheduled?: boolean;
  entries: readonly CreditEntry[];
}

/**
 * For each of `withdrawnIds`: the last round whose unplayed rows still count
 * (0 when none does). Every row of a round paired on its own counts; in a
 * scheduled round only one the entrant appeared in moves the cutoff.
 */
export function entrantCreditCutoffs(
  withdrawnIds: Iterable<string>,
  rounds: readonly EntrantCreditRound[],
): Map<string, number> {
  const cutoffs = new Map<string, number>();
  for (const id of withdrawnIds) cutoffs.set(id, 0);
  if (cutoffs.size === 0) return cutoffs;
  for (const round of rounds) {
    for (const entry of round.entries) {
      const current = cutoffs.get(entry.entrantId);
      if (current === undefined || round.roundNumber <= current) continue;
      if (!round.scheduled || entry.appeared) cutoffs.set(entry.entrantId, round.roundNumber);
    }
  }
  return cutoffs;
}

/** Whether some scheduled round holds an unplayed row of a withdrawn entrant. */
export function entrantCreditCutoffsMatter(
  withdrawnIds: ReadonlySet<string>,
  rounds: readonly EntrantCreditRound[],
): boolean {
  if (withdrawnIds.size === 0) return false;
  return rounds.some(
    (round) => round.scheduled === true && round.entries.some((e) => e.unplayed && withdrawnIds.has(e.entrantId)),
  );
}

/**
 * Whether a row credits its points to the entrant: always for a row played at
 * the board and for an active entrant (`cutoff` undefined); an unplayed row of
 * a withdrawn entrant only through their cutoff round.
 */
export function creditsRow(unplayed: boolean, roundNumber: number, cutoff: number | undefined): boolean {
  return cutoff === undefined || !unplayed || roundNumber <= cutoff;
}

// ─── Players ────────────────────────────────────────────────────────────────

/** The player was at the board in this row: a game with a result, or a forfeit win. */
function appeared(row: CreditRound["pairings"][number], isWhite: boolean): boolean {
  if (row.blackPlayerId === null) return false;
  if (PLAYED.has(row.result)) return true;
  return isWhite ? row.result === "WHITE_WIN_FORFEIT" : row.result === "BLACK_WIN_FORFEIT";
}

/** A round of games as entrant rows: white and black of every game. */
function playerEntries(round: CreditRound): EntrantCreditRound {
  const entries: CreditEntry[] = [];
  for (const row of round.pairings) {
    const unplayed = isUnplayed(row.result);
    entries.push({ entrantId: row.whitePlayerId, appeared: appeared(row, true), unplayed });
    if (row.blackPlayerId !== null) entries.push({ entrantId: row.blackPlayerId, appeared: appeared(row, false), unplayed });
  }
  return { roundNumber: round.roundNumber, scheduled: round.scheduled, entries };
}

/**
 * For each of `withdrawnIds`: the last round whose unplayed results still
 * count (0 when none does). Pass every completed round of the tournament, not
 * just the ones a table folds, so "standings after round N" does not change
 * when later rounds are played.
 */
export function unplayedCreditCutoffs(
  withdrawnIds: Iterable<string>,
  rounds: readonly CreditRound[],
): Map<string, number> {
  return entrantCreditCutoffs(withdrawnIds, rounds.map(playerEntries));
}

/**
 * Whether the cutoffs can change a total at all: some scheduled round holds a
 * bye / forfeit of a withdrawn player. Otherwise every row counts and the
 * cutoffs need not be read from rounds outside the folded ones.
 */
export function creditCutoffsMatter(
  withdrawnIds: ReadonlySet<string>,
  rounds: readonly CreditRound[],
): boolean {
  return entrantCreditCutoffsMatter(withdrawnIds, rounds.map(playerEntries));
}

/**
 * Whether a result credits its points to the player: always for a game played
 * at the board and for an active player (`cutoff` undefined); for a withdrawn
 * player's bye / forfeit only through their cutoff round.
 */
export function creditsUnplayed(
  result: GameResult | string,
  roundNumber: number,
  cutoff: number | undefined,
): boolean {
  return creditsRow(isUnplayed(result), roundNumber, cutoff);
}

// ─── Teams ──────────────────────────────────────────────────────────────────

/** The columns of a team match the team rule reads (a bye: no away team). */
export interface TeamCreditMatch {
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  /** The boards; empty = a match stored without board rows (see `teamAppeared`). */
  boardPairings: readonly TeamCreditBoard[];
  /**
   * League WTO port, phase 5 (`TeamPairing.withdrawalForfeit`): the match was
   * scored lost by forfeit for a withdrawn team by rule (SVW WTO § 8 (2) S. 6).
   * Absent = not read (false).
   */
  withdrawalForfeit?: boolean;
}

/** The columns of a board the team rule reads. */
export interface TeamCreditBoard {
  /** The result the match score counts: `boardScoringResult` (the official score where one is set). */
  result: GameResult | string;
  /**
   * The result played at the board (`BoardPairing.result`) when an official
   * score overrides it; absent = `result` is the played one. Read only by the
   * SVW § 15 (6) floor ("mindestens die tatsächlich erspielten Brettpunkte").
   */
  playedResult?: GameResult | string;
  /** Null: a board only one side could staff (or a bye board): no opposing player. */
  blackPlayerId: string | null;
  /** `BoardPairing.whiteIsHome`: the side white sits for. Null / absent: unknown. */
  whiteIsHome?: boolean | null;
}

export interface TeamCreditRound {
  roundNumber: number;
  /** Rows written with the whole schedule (see `isScheduledRound`). Absent = paired on its own. */
  scheduled?: boolean;
  teamPairings: readonly TeamCreditMatch[];
}

/**
 * The team's player was at this board (`isHome`: the team is the home team):
 * a game played at the board (both players were there), or a forfeit won by
 * the team's player against a seated opponent. A board without an opposing
 * player proves nothing: `buildMatchBoards` writes a board only one side can
 * staff as the present player's forfeit win at schedule time, before anyone
 * came (review finding 1). The side of a forfeit win is the board's recorded
 * side (`whiteIsHome`); a row without one (written before the column) cannot
 * prove an absence, so it counts as there.
 */
function teamAtBoard(board: TeamCreditBoard, isHome: boolean): boolean {
  if (board.blackPlayerId === null) return false;
  if (PLAYED.has(board.result)) return true;
  if (board.result !== "WHITE_WIN_FORFEIT" && board.result !== "BLACK_WIN_FORFEIT") return false;
  if (board.whiteIsHome !== true && board.whiteIsHome !== false) return true;
  const ownIsWhite = board.whiteIsHome === isHome;
  return ownIsWhite === (board.result === "WHITE_WIN_FORFEIT");
}

/**
 * The team was at the board in this match: it has an opponent and one of its
 * boards shows it there (`teamAtBoard`). A match stored without board rows
 * (an import may keep only the score) counts as played when its score shows a
 * result; a 0-0 without rows is what `buildMatchBoards` leaves when neither
 * side can staff any board, a double no-show (review finding 3).
 */
function teamAppeared(match: TeamCreditMatch, isHome: boolean): boolean {
  if (match.awayTeamId === null) return false;
  if (match.boardPairings.length === 0) {
    // A lineup division's match a withdrawal scored by its score alone (no
    // board could be seated): only the side awarded the points was there.
    if (match.withdrawalForfeit === true) return (isHome ? match.homeScore : match.awayScore) > 0;
    return match.homeScore + match.awayScore > 0;
  }
  return match.boardPairings.some((b) => teamAtBoard(b, isHome));
}

/** A bye, or a match the team did not come to: points not won at the board. */
export function teamMatchUnplayed(match: TeamCreditMatch, teamId: string): boolean {
  return !teamAppeared(match, match.homeTeamId === teamId);
}

/** A round of team matches as entrant rows: home and away of every match. */
function teamEntries(round: TeamCreditRound): EntrantCreditRound {
  const entries: CreditEntry[] = [];
  for (const match of round.teamPairings) {
    const home = teamAppeared(match, true);
    entries.push({ entrantId: match.homeTeamId, appeared: home, unplayed: !home });
    if (match.awayTeamId !== null) {
      const away = teamAppeared(match, false);
      entries.push({ entrantId: match.awayTeamId, appeared: away, unplayed: !away });
    }
  }
  return { roundNumber: round.roundNumber, scheduled: round.scheduled, entries };
}

/** `unplayedCreditCutoffs` for withdrawn teams: the last round whose bye / match not come to still counts. */
export function teamUnplayedCreditCutoffs(
  withdrawnIds: Iterable<string>,
  rounds: readonly TeamCreditRound[],
): Map<string, number> {
  return entrantCreditCutoffs(withdrawnIds, rounds.map(teamEntries));
}

/** `creditCutoffsMatter` for withdrawn teams. */
export function teamCreditCutoffsMatter(
  withdrawnIds: ReadonlySet<string>,
  rounds: readonly TeamCreditRound[],
): boolean {
  return entrantCreditCutoffsMatter(withdrawnIds, rounds.map(teamEntries));
}

// ─── Struck matches (a regulation option, SVW WTO § 8 (2)) ───────────────────
//
// Team leagues (docs/plans/team-leagues.md, Phase 2, finding F2): some
// regulations strike every match of a team that withdrew after coming to
// fewer than X % of its matches — its own results and its opponents' results
// against it leave the table, as if it never took part. At X % or more the
// rule above applies (it keeps what it came to). Off unless the division sets
// `Tournament.leagueStrikeWithdrawnPercent`.

/** A match of a withdrawn team as the strike rule reads it. */
export interface TeamStrikeMatch extends TeamCreditMatch {
  /**
   * The match counts in the table: its round is completed, or — a league
   * round robin — it is decided in a round still open (`isMatchDecided`).
   * Only such a match can show the team came.
   */
  completed: boolean;
  /** The round it belongs to (read by `upToRound`). */
  roundNumber?: number;
}

export interface StrikeOptions {
  /**
   * A table "after round N": a team that came to a match after round N had
   * not withdrawn yet then, so it is not struck in that table.
   */
  upToRound?: number;
  /**
   * The team's planned number of matches, where the schedule is not written in
   * one go (a manual round robin, a team Swiss: (teams − 1) × cycles, the
   * planned rounds): the denominator is the larger of it and the matches that
   * exist. Absent: the existing matches (a schedule written in one go has them all).
   */
  plannedMatches?: number;
  /**
   * The round each withdrawn team's results stand up to, where the director
   * named one (`Team.withdrawnAfterRound`): a match finished after it is not
   * counted as finished (league WTO port, phase 5).
   */
  withdrawnAfterRound?: ReadonlyMap<string, number>;
}

/**
 * "Regulär beendet" (SVW WTO § 8 (2) S. 4 / S. 6; league WTO port, phase 5):
 * a match (not a bye) the table counts (`completed`, the caller's rule) in
 * which at least one game was played at the board — by the played result,
 * not an official score. A match lost by forfeit as a whole (one side did not
 * come: every board a forfeit or an empty seat), a double no-show and a match
 * a withdrawal scored (`withdrawalForfeit`) are not regularly finished; a
 * match whose games were played and some boards forfeited is. A match stored
 * without boards (an import keeping only the score) counts when its score
 * shows a result.
 *
 * Before the WTO port the strike counted the matches the team "came to"
 * (`teamAppeared`: also a forfeit win against a seated opponent who did not
 * come); the text asks for the matches regularly finished, so a match won or
 * lost by forfeit no longer counts.
 */
export function matchRegularlyFinished(match: TeamStrikeMatch): boolean {
  if (match.awayTeamId === null || !match.completed || match.withdrawalForfeit === true) return false;
  if (match.boardPairings.length === 0) return match.homeScore + match.awayScore > 0;
  return match.boardPairings.some((b) => b.blackPlayerId !== null && PLAYED.has(b.playedResult ?? b.result));
}

/** One withdrawn team's matches as § 8 (2) counts them. */
export interface WithdrawalTally {
  /** Its matches against another team that exist (byes are no matches). */
  existing: number;
  /** The denominator: the larger of `existing` and the planned matches. */
  total: number;
  /** Regularly finished (`matchRegularlyFinished`) up to its withdrawal round. */
  finished: number;
  /** A match regularly finished after `upToRound` (a table "after round N" does not strike it). */
  finishedLater: boolean;
}

/**
 * The one count behind the strike and the withdrawal treatment: the team's
 * matches, how many were regularly finished — only up to the round the
 * director named as its withdrawal (`withdrawnAfterRound`), when named —, and
 * the denominator (the planned matches where the schedule is not written in
 * one go).
 */
export function withdrawalTally(
  teamId: string,
  matches: readonly TeamStrikeMatch[],
  options: Omit<StrikeOptions, "withdrawnAfterRound"> & { withdrawnAfterRound?: number | null } = {},
): WithdrawalTally {
  let existing = 0;
  let finished = 0;
  let finishedLater = false;
  for (const match of matches) {
    if (match.awayTeamId === null) continue;
    if (match.homeTeamId !== teamId && match.awayTeamId !== teamId) continue;
    existing += 1;
    if (!matchRegularlyFinished(match)) continue;
    const round = match.roundNumber ?? 0;
    if (typeof options.withdrawnAfterRound === "number" && round > options.withdrawnAfterRound) continue;
    finished += 1;
    if (options.upToRound !== undefined && round > options.upToRound) finishedLater = true;
  }
  return { existing, total: Math.max(existing, options.plannedMatches ?? 0), finished, finishedLater };
}

/** Whether a tally lies below the threshold ("weniger als X %"; exactly X % is not below). */
export function belowStrikeThreshold(tally: Pick<WithdrawalTally, "finished" | "total">, thresholdPercent: number): boolean {
  return tally.finished * 100 < thresholdPercent * tally.total;
}

/** Whether a threshold is one (1..100); null / 0 / outside = the rule is off. */
export function strikeThresholdOn(thresholdPercent: number | null | undefined): thresholdPercent is number {
  return !!thresholdPercent && thresholdPercent >= 1 && thresholdPercent <= 100;
}

/**
 * The withdrawn teams whose matches are struck: those that regularly finished
 * fewer than `thresholdPercent` % of their matches (`withdrawalTally`; every
 * scheduled match counts in the denominator, played or not; a bye does not;
 * exactly the threshold keeps them). A team with no match is not struck
 * (nothing to strike). `thresholdPercent` outside 1..100 strikes nobody.
 */
export function struckWithdrawnTeams(
  withdrawnIds: Iterable<string>,
  matches: readonly TeamStrikeMatch[],
  thresholdPercent: number | null | undefined,
  options: StrikeOptions = {},
): Set<string> {
  const struck = new Set<string>();
  if (!strikeThresholdOn(thresholdPercent)) return struck;
  for (const id of withdrawnIds) {
    const tally = withdrawalTally(id, matches, { ...options, withdrawnAfterRound: options.withdrawnAfterRound?.get(id) });
    if (tally.finishedLater) continue;
    if (tally.existing > 0 && belowStrikeThreshold(tally, thresholdPercent)) struck.add(id);
  }
  return struck;
}

/** The rounds without the matches and byes of the struck teams (`struckWithdrawnTeams`). */
export function withoutStruckMatches<R extends { teamPairings: readonly TeamCreditMatch[] }>(
  rounds: readonly R[],
  struck: ReadonlySet<string>,
): R[] {
  if (struck.size === 0) return [...rounds];
  return rounds.map((round) => ({
    ...round,
    teamPairings: round.teamPairings.filter(
      (tp) => !struck.has(tp.homeTeamId) && (tp.awayTeamId === null || !struck.has(tp.awayTeamId)),
    ),
  }));
}

/**
 * Whether a match credits its match points and board points to the team:
 * always for an active team (`cutoff` undefined) and a match it came to; a
 * withdrawn team's bye / match not come to only through its cutoff round.
 */
export function teamMatchCredits(
  match: TeamCreditMatch,
  teamId: string,
  roundNumber: number,
  cutoff: number | undefined,
): boolean {
  return cutoff === undefined || creditsRow(teamMatchUnplayed(match, teamId), roundNumber, cutoff);
}
