/**
 * The Berlin count ("Berliner Wertung") of team matches — one definition for
 * the level knockout match (`knockout/team-tiebreak.ts`, DSB TO H-4.8) and the
 * league tiebreak TEAM_BERLIN (docs/plans/team-leagues.md, Phase 1).
 *
 * A board won is worth `boardCount − board + 1` points (board 1 = boardCount,
 * the last board 1; DSB: 4 boards → 4, 3, 2, 1), a drawn board half of that
 * to each side. A board won by forfeit counts as won (its board point counts
 * in the match); an open board counts nothing.
 */
import { gamePoints } from "@/lib/knockout/bracket-ranking";
import { teamCreditsMatch } from "./team-context";
import type { TeamTiebreakFn } from "./team-types";
import { groupMetEvenly } from "./direct-encounter-rank";

/** One board of a team match as the Berlin count reads it. */
export interface BerlinBoard {
  boardNumber: number;
  result: string;
  blackPlayerId: string | null;
  /** The side white sits for; null / absent counts as home (rows before the column). */
  whiteIsHome?: boolean | null;
}

/** The weight of a board: `boardCount − board + 1`, at least 1 (a board beyond the count). */
export function berlinBoardWeight(boardNumber: number, boardCount: number): number {
  return Math.max(1, boardCount - boardNumber + 1);
}

/** The Berlin count of one team match for its home and its away team. */
export function berlinMatchCount(
  boards: readonly BerlinBoard[],
  boardCount: number,
): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const board of boards) {
    const weight = berlinBoardWeight(board.boardNumber, boardCount);
    // A board only one side could staff: its forfeit win counts, nothing else.
    const pts =
      board.blackPlayerId === null
        ? board.result === "WHITE_WIN_FORFEIT"
          ? { white: 1, black: 0 }
          : { white: 0, black: 0 }
        : gamePoints(board.result);
    const whiteIsHome = board.whiteIsHome !== false;
    home += (whiteIsHome ? pts.white : pts.black) * weight;
    away += (whiteIsHome ? pts.black : pts.white) * weight;
  }
  return { home, away };
}

/** `TiebreakConfig.parameters` of TEAM_BERLIN. */
export interface TeamBerlinParams {
  /**
   * Every match of the team (the "Summe der Berliner Wertungen", e.g. SVW WTO
   * § 17 (4)). Absent / false (league WTO port, phase 1): only the matches
   * between the teams tied before it — SVW WTO § 15 (2): "aus den direkten
   * Begegnungen … dann die Berliner Wertung" (finding F5). The ranking passes
   * the tie group as `groupTeamIds`, as for TEAM_DIRECT_ENCOUNTER.
   */
  allMatches?: boolean;
  /**
   * The parameter of before the WTO port (direct encounters only, which is now
   * the meaning without a parameter): accepted and ignored, so stored configs
   * and backups keep working. A config with neither key that was stored
   * before the port outside a league season was given `allMatches: true` by
   * the migration `20261221000000_league_wto_defaults`.
   */
  directEncounterOnly?: boolean;
}

/** Whether TEAM_BERLIN's parameters limit it to the direct encounters of the tie group (everything but `allMatches: true`). */
export function isDirectEncounterBerlin(params: unknown): boolean {
  return (params as TeamBerlinParams | null | undefined)?.allMatches !== true;
}

/**
 * TEAM_BERLIN: the Berlin count of the direct encounters of the tie group
 * (`groupTeamIds`: the teams tied before it), and only when every pair of the
 * group met equally often (`groupMetEvenly`), otherwise 0 for every member.
 * With `allMatches`, the Berlin count summed over every team match of the
 * team. A bye has no boards and adds nothing; a withdrawn team counts only the
 * matches its standings credit (`teamCreditsMatch`, the rule of its match and
 * board points).
 */
export const calculateTeamBerlin: TeamTiebreakFn = (ctx, teamId, params) => {
  const group = isDirectEncounterBerlin(params)
    ? new Set((params?.groupTeamIds as string[] | undefined) ?? [])
    : null;
  // The direct matches separate the group only when every pair met, equally
  // often (review finding 7: mid-season A met B and C, B and C not yet — A
  // must not lead for having played more).
  if (group && !groupMetEvenly([...group], groupEncounters(ctx.rounds, group))) return 0;
  let total = 0;
  for (const round of ctx.rounds) {
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null) continue;
      const isHome = tp.homeTeamId === teamId;
      if (!isHome && tp.awayTeamId !== teamId) continue;
      if (group && !group.has(isHome ? tp.awayTeamId : tp.homeTeamId)) continue;
      if (!teamCreditsMatch(ctx.teams, ctx.creditCutoffs, teamId, tp, round.roundNumber)) continue;
      const { home, away } = berlinMatchCount(tp.boardPairings, ctx.tournament.boardCount);
      total += isHome ? home : away;
    }
  }
  return total;
};

/** The matches between members of a tie group (one entry per match, byes left out). */
function* groupEncounters(
  rounds: readonly { teamPairings: readonly { homeTeamId: string; awayTeamId: string | null }[] }[],
  group: ReadonlySet<string>,
): Generator<{ a: string; b: string }> {
  for (const round of rounds) {
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId !== null && group.has(tp.homeTeamId) && group.has(tp.awayTeamId)) yield { a: tp.homeTeamId, b: tp.awayTeamId };
    }
  }
}
