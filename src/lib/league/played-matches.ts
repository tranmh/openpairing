/**
 * The tables of a league round robin count what is played
 * (docs/plans/team-leagues.md, Phase 3, part C; review findings 1, 2, 13).
 *
 * A league season runs over months and a match gets postponed: round 3 is
 * played while a match of round 2 waits for its new date. The round with the
 * postponed match stays open (IN_PROGRESS — or PAIRED when nothing of it was
 * entered yet), so a table that only reads COMPLETED rounds would leave out
 * every match of that round, and of every round after it that is not
 * complete either. A league table (nuLiga, Portal64) counts each decided
 * match as soon as its result is in.
 *
 * Scope, deliberately narrow, keyed on the system of the round's STAGE (else
 * the tournament type) — never on the tournament type alone, so a team round
 * robin stage of a pipeline and the knockout stage appended to a league
 * round robin each follow their own rule (`roundCountsPlayed`):
 *
 * - only a team round robin (`RR_TEAM`) stage of a division of a league
 *   season (`Event.kind` LEAGUE_SEASON): its schedule is fixed, so a
 *   postponed match changes nothing but the moment its points arrive;
 * - a team Swiss and a team knockout keep reading completed rounds only:
 *   their next round is paired from the previous results, so a postponed
 *   match must be played (or decided) before the next round is paired
 *   (`PREVIOUS_ROUND_INCOMPLETE`, with the note about the postponed match);
 * - every individual type and every team round robin outside a league
 *   season: unchanged (completed rounds only).
 *
 * In a round not yet completed a match counts once it is decided
 * (`isMatchDecided`, `match-decided.ts`: played at the board — a pure forfeit
 * or boardless match only once its round is completed); a bye counts once
 * the round is under way (IN_PROGRESS), never in a round nobody has started.
 * Pure.
 */
import type { RoundStatus } from "@/generated/prisma/client";
import { isSystem, type SystemInput } from "@/lib/tournament-types";
import { isLeagueSeason } from "./season";
import { isMatchDecided, reportVisibility, type DecidableBoard } from "./match-decided";
import { inLeagueSeason, type SeasonFactRow } from "./season-fact";

export { isMatchDecided, matchPlayedAtBoards, reportDecidesMatch } from "./match-decided";

/** Whether a table of `system` (a stage's system, else the tournament type) in this event counts open rounds. */
export function countsPlayedMatches(system: SystemInput, event: { kind?: string | null } | null | undefined): boolean {
  // RR_TEAM only: the Swiss / knockout team systems pair from the previous
  // results; the individual systems have no team match (module comment).
  return isSystem(system, "RR_TEAM") && isLeagueSeason(event);
}

/** What decides the rule for the rounds of one tournament: its type and whether it is a division of a league season. */
export interface TableRule {
  /** `Tournament.type`: the system of a round without a stage. */
  type: SystemInput;
  /** A division of a league season (`inLeagueSeason`). */
  league: boolean;
  /**
   * Phase 5 review M1: a public table of a division that does not release
   * captain results before approval (`leagueReleaseResults` off): a match
   * whose report awaits approval is held back (`reportVisibility` "held") —
   * left out like an open match, in every round, a completed one included.
   */
  holdBackUnreleased?: boolean;
  /** The table as it stands now: the decided matches of every open round count, whatever the system. */
  live?: boolean;
}

/** Who reads the table: a public surface passes `publicView` (Phase 5 review M1). */
export interface TableViewOptions {
  publicView?: boolean;
}

export function tableRuleOf(
  t: { type: SystemInput; leagueReleaseResults?: boolean | null } & SeasonFactRow,
  view: TableViewOptions = {},
): TableRule {
  // `inLeagueSeason`: the event's kind, or on the offline binary the checked-out division's own fact (review m1).
  const rule: TableRule = { type: t.type, league: inLeagueSeason(t) };
  if (view.publicView === true && t.leagueReleaseResults === false) rule.holdBackUnreleased = true;
  return rule;
}

/** Whether a table of `rule` holds a match back (its report awaits approval and the public view does not see it). */
export function heldBackByRule(rule: TableRule, match: { awayTeamId: string | null; reportStatus?: string | null }): boolean {
  return (
    rule.holdBackUnreleased === true &&
    match.awayTeamId !== null &&
    reportVisibility(match.reportStatus, { publicView: true, releaseResults: false }) === "held"
  );
}

/** A tournament outside a league season: completed rounds only (the rule's neutral value). */
export const COMPLETED_ONLY: TableRule = { type: null, league: false };

/** The stage relation a round is read with so `roundCountsPlayed` knows its system. */
export const TABLE_ROUND_STAGE_SELECT = { stage: { select: { pairingSystem: true } } } as const;

/** A round as the rule reads it: its stage's system (absent / null: the tournament type). */
export interface RuleRound {
  stage?: { pairingSystem: string } | null;
}

/** Whether a round not completed contributes its decided matches to a table. */
export function roundCountsPlayed(rule: TableRule, round: RuleRound): boolean {
  return rule.live === true || (rule.league && isSystem(round.stage?.pairingSystem ?? rule.type, "RR_TEAM"));
}

/** The round statuses a table reads: every round with a pairing for a league division, else completed rounds. */
export function tableRoundStatuses(rule: TableRule | boolean): RoundStatus[] {
  const league = typeof rule === "boolean" ? rule : rule.league || rule.live === true;
  return league ? ["PAIRED", "IN_PROGRESS", "COMPLETED"] : ["COMPLETED"];
}

interface PlayedMatch {
  homeTeamId?: string;
  awayTeamId: string | null;
  boardPairings: readonly DecidableBoard[];
  /** The match report's status (Phase 5, `reportDecidesMatch`); absent = the boards alone decide. */
  reportStatus?: string | null;
}

interface PlayedRound extends RuleRound {
  status: RoundStatus;
  teamPairings: readonly PlayedMatch[];
}

/**
 * Whether a match (or a bye: `awayTeamId` null) of a round of `status` counts
 * in a table that counts played matches. A match the rule holds back
 * (`heldBackByRule`) never counts.
 */
export function countsInTable(match: PlayedMatch, status: RoundStatus, rule?: TableRule): boolean {
  if (rule && heldBackByRule(rule, match)) return false;
  if (status === "COMPLETED") return true;
  return match.awayTeamId === null ? status === "IN_PROGRESS" : isMatchDecided(match, status);
}

/** A round as a table counts it: `openTeamIds` = the teams of the matches left out (still open). */
export type CountedRound<R> = R & { openTeamIds?: readonly string[] };

/**
 * The rounds as a table counts them: a completed round whole; a round not
 * completed — only where `roundCountsPlayed` — with its decided matches only
 * (and its byes once it is under way), the teams of the matches left out
 * named in `openTeamIds` (a team absent from a counted round has an open
 * match, not a bye: review finding 4); a round left without any match is
 * dropped, and so is every round not completed where the rule does not apply
 * (outside a league season the rounds are returned as read: the query asked
 * for completed rounds only).
 */
export function playedRoundsOf<R extends PlayedRound>(rounds: readonly R[], rule: TableRule): CountedRound<R>[] {
  // Outside a league season the query read completed rounds only
  // (`tableRoundsWhere`): nothing to sort out — unless a public table holds
  // unapproved captain results back (Phase 5 review M1).
  if (!rule.league && !rule.live && rule.holdBackUnreleased !== true) return [...rounds];
  const out: CountedRound<R>[] = [];
  for (const round of rounds) {
    if (round.status === "COMPLETED" && !round.teamPairings.some((tp) => heldBackByRule(rule, tp))) {
      out.push(round);
      continue;
    }
    if (round.status !== "COMPLETED" && !roundCountsPlayed(rule, round)) continue;
    const teamPairings: R["teamPairings"][number][] = [];
    const openTeamIds: string[] = [];
    for (const tp of round.teamPairings) {
      if (countsInTable(tp, round.status, rule)) teamPairings.push(tp);
      else if (tp.awayTeamId !== null) {
        if (tp.homeTeamId) openTeamIds.push(tp.homeTeamId);
        openTeamIds.push(tp.awayTeamId);
      }
    }
    if (teamPairings.length > 0) out.push({ ...round, teamPairings, ...(openTeamIds.length > 0 ? { openTeamIds } : {}) });
  }
  return out;
}

/** A round with a decided match of two teams (the table's "after round N" may name it). */
export function hasPlayedMatch(round: Pick<PlayedRound, "status" | "teamPairings">, rule?: TableRule): boolean {
  return round.teamPairings.some((tp) => tp.awayTeamId !== null && !(rule && heldBackByRule(rule, tp)) && isMatchDecided(tp, round.status));
}

/**
 * Whether a round is one of a table's rounds (the round selector, the "after
 * round N" bound): completed, or — where the rule applies — with a decided
 * match of two teams.
 */
export function isTableRound(rule: TableRule, round: PlayedRound): boolean {
  if (round.status === "COMPLETED") {
    // A public table holding back every match of a completed round has
    // nothing of it to show (`playedRoundsOf` drops it too).
    return !(rule.holdBackUnreleased === true && round.teamPairings.length > 0 && round.teamPairings.every((tp) => heldBackByRule(rule, tp)));
  }
  return roundCountsPlayed(rule, round) && hasPlayedMatch(round, rule);
}
