/**
 * When a division's table is its final table (docs/plans/team-leagues.md,
 * Phase 2b; SVW WTO § 15 (6) applies to the final table only).
 *
 * One definition for every surface — dashboard, public page, kiosk, Excel
 * standings and crosstable, prize list, season rollover: they all rank
 * through `calculateTeamStandings`, which asks `loadIsFinalTable`. A table is
 * final when
 *
 * - every round the tournament plans exists (`Tournament.rounds`: a standard
 *   round robin writes it with the schedule — double round robins included —,
 *   a manual round robin or a team Swiss is planned with it);
 * - every match is decided: a round is COMPLETED, or — a team round robin
 *   stage of a league season, whose tables count what is played
 *   (`roundCountsPlayed`, Phase 3 part C) — every match of it between two
 *   teams is decided by the one predicate `isMatchDecided` (played at the
 *   board; a pure forfeit / boardless match only in a completed round). An
 *   open match (a postponed match not played yet) means not final;
 * - the table asked for is the last one: no round named, or a round at or
 *   after the last round (the pages always name the round they show).
 * - a match of a struck team (SVW WTO § 8 (2) S. 4: withdrawn with fewer than
 *   half its matches regularly finished; `loadStruckTeamIds`) is not open:
 *   it counts for nobody and is never played (league WTO port, phase 5).
 *
 * Pure apart from `loadIsFinalTable`.
 */
import type { RoundStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { SystemInput } from "@/lib/tournament-types";
import { isMatchDecided } from "./match-decided";
import { isStruckMatch, NO_STRUCK } from "./struck-matches";
import { heldBackByRule, roundCountsPlayed, TABLE_ROUND_STAGE_SELECT, tableRuleOf, type RuleRound, type TableRule } from "./played-matches";

export interface FinalTableRound extends RuleRound {
  roundNumber: number;
  status: RoundStatus;
  teamPairings: readonly {
    homeTeamId?: string;
    awayTeamId: string | null;
    boardPairings: readonly { result: string; blackPlayerId: string | null }[];
    /** The match report's status (`reportDecidesMatch`). */
    reportStatus?: string | null;
  }[];
}

export function isFinalTable(args: {
  /** `Tournament.rounds`. */
  plannedRounds: number;
  rounds: readonly FinalTableRound[];
  /**
   * Whether a round not completed may still be decided match by match: a
   * boolean for every round, or per round (`roundCountsPlayed`, keyed on the
   * round's stage system).
   */
  countsPlayed: boolean | ((round: FinalTableRound) => boolean);
  /** The round the table is asked for; undefined = the current table. */
  upToRound?: number;
  /** The struck teams (`loadStruckTeamIds`): their matches hold nothing open. */
  struckTeamIds?: ReadonlySet<string>;
}): boolean {
  const { plannedRounds, rounds, countsPlayed, upToRound } = args;
  const struck = args.struckTeamIds ?? NO_STRUCK;
  if (rounds.length === 0) return false;
  const numbers = new Set(rounds.map((r) => r.roundNumber));
  if (numbers.size < plannedRounds) return false;
  const last = Math.max(...numbers);
  if (upToRound !== undefined && upToRound < last) return false;
  const counts = typeof countsPlayed === "function" ? countsPlayed : () => countsPlayed;
  return rounds.every(
    (r) =>
      r.status === "COMPLETED" ||
      (counts(r) &&
        r.teamPairings.every((tp) => tp.awayTeamId === null || isStruckMatch(tp, struck) || isMatchDecided(tp, r.status))),
  );
}

/** `isFinalTable` for a tournament: reads its rounds (status and board results only). */
export async function loadIsFinalTable(
  tournamentId: string,
  tournament: { type: SystemInput; rounds: number; event?: { kind?: string | null } | null },
  upToRound?: number,
  /**
   * The table rule the caller read (Phase 5 review M1): a public table that
   * holds a captain report back (`heldBackByRule`) is not final while it does.
   */
  ruleOfCaller?: TableRule,
  /** The struck teams the caller read (`loadStruckTeamIds`). */
  struckTeamIds?: ReadonlySet<string>,
): Promise<boolean> {
  const rounds = await db.round.findMany({
    where: { tournamentId },
    select: {
      roundNumber: true,
      status: true,
      ...TABLE_ROUND_STAGE_SELECT,
      teamPairings: {
        select: { homeTeamId: true, awayTeamId: true, reportStatus: true, boardPairings: { select: { result: true, blackPlayerId: true } } },
      },
    },
  });
  const rule = ruleOfCaller ?? tableRuleOf(tournament);
  if (rule.holdBackUnreleased && rounds.some((r) => r.teamPairings.some((tp) => heldBackByRule(rule, tp)))) return false;
  return isFinalTable({
    plannedRounds: tournament.rounds,
    rounds,
    countsPlayed: (r) => roundCountsPlayed(rule, r),
    upToRound,
    struckTeamIds,
  });
}
