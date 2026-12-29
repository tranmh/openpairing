/**
 * The pure parts of a league division's regulation options in its table
 * (docs/plans/team-leagues.md, Phase 2b; findings P5 / P6 / P8 of
 * docs/plans/team-leagues-diff-findings.md): which point deductions a table
 * shows, the board points the SVW § 15 (6) rule may deduct, and the places
 * at which title, promotion and relegation are decided. The calculator
 * (`calculateTeamStandings`) reads the rows and hands the result to
 * `rankTeamStandings` (`TeamRankingOptions`).
 *
 * Pure: no database access.
 */
import type { TeamPenaltyInput } from "./team-ranking";
import { teamMatchUnplayed, teamPlayedBoardPoints, type TeamCreditMatch } from "./withdrawal";

/** A stored point deduction (`TeamPenalty`). */
export interface StoredTeamPenalty {
  teamId: string;
  matchPoints: number;
  boardPoints: number;
  /** The first round whose table shows it; null = every table. */
  fromRound: number | null;
}

/**
 * The deductions a table shows: every one for the current table
 * (`upToRound` undefined), else those in effect from a round up to it.
 */
export function penaltiesInEffect(
  penalties: readonly StoredTeamPenalty[],
  upToRound: number | undefined,
): TeamPenaltyInput[] {
  return penalties
    .filter((p) => upToRound === undefined || p.fromRound === null || p.fromRound <= upToRound)
    .map(({ teamId, matchPoints, boardPoints }) => ({ teamId, matchPoints, boardPoints }));
}

/**
 * SVW WTO § 15 (6) / (7): per team, the board points that may be deducted
 * from its wins by forfeit — for every match it won because the opponent did
 * not come (`teamMatchUnplayed` of the opponent), its board points above the smallest win, boards / 2 + ½ (8 boards:
 * 4½, so up to 3½ from an 8:0; 4 boards: up to 1½ from a 4:0 — § 15 (7)'s
 * scaling). The regulation keeps at least the points actually played: in a
 * match the opponent did not come to no board was played, so the smallest
 * win is the floor.
 *
 * The rule's two cases are read from the score the table counts (`result` =
 * `boardScoringResult`, league WTO port phase 4): a match the director scored
 * n:0 by forfeit through the official score — § 15 (3) S. 1 (fewer than half
 * the boards: "tritt nicht an oder erscheint … mit weniger als vier Spielern",
 * one sentence, Nichtantreten) or § 15 (4) (an ineligible player) — shows the
 * loser at no board, as a match not come to does. The floor is then the
 * larger of the smallest win and the board points the winner won in games
 * played at the board (`teamPlayedBoardPoints` over `playedResult`): "jedoch
 * bleiben mindestens die tatsächlich erspielten Brettpunkte erhalten". An
 * n:0 played over the board shows both teams there: nothing deducted.
 */
export function forfeitDeductibleBoardPoints(
  rounds: readonly { teamPairings: readonly TeamCreditMatch[] }[],
  boardCount: number,
): Map<string, number> {
  const floor = Math.max(boardCount, 1) / 2 + 0.5;
  const out = new Map<string, number>();
  for (const round of rounds) {
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null) continue;
      for (const [teamId, oppId, own, opp] of [
        [tp.homeTeamId, tp.awayTeamId, tp.homeScore, tp.awayScore],
        [tp.awayTeamId, tp.homeTeamId, tp.awayScore, tp.homeScore],
      ] as const) {
        // Won, and the opponent did not come. The winner's own presence is not
        // asked: a seat the opponent left empty is stored as the present
        // player's forfeit win against no one (`buildMatchBoards`), which
        // proves no appearance (`teamMatchUnplayed`); a double no-show is 0:0.
        if (own <= opp || !teamMatchUnplayed(tp, oppId)) continue;
        const kept = Math.max(floor, teamPlayedBoardPoints(tp, teamId === tp.homeTeamId));
        const d = Math.max(0, own - kept);
        if (d > 0) out.set(teamId, (out.get(teamId) ?? 0) + d);
      }
    }
  }
  return out;
}

/** The zone settings `decidingBorders` reads (the division's columns). */
export interface DecidingBorderSlots {
  promotionSlots: number | null | undefined;
  relegationSlots: number | null | undefined;
  promotionPlayoff?: boolean | null;
  relegationPlayoff?: boolean | null;
  /** The border after the first place decides even when it is no promotion border (`Tournament.leagueDeductionTitle`). */
  leagueDeductionTitle?: boolean | null;
}

/**
 * The places after which the title, promotion and relegation are decided,
 * counted over the active teams (1 = between the first and the second), as
 * `divisionZones` (src/lib/league/zones.ts) draws them: the promotion border,
 * the border after a promotion play-off place, the border above a relegation
 * play-off place and the relegation border — the relegation places over the
 * active teams (a withdrawn team is relegated in addition, SVW WTO § 11 (3)). A play-off
 * place is a stake of promotion or relegation ("Auf- oder Abstieg").
 *
 * The title (Phase 2b review finding 10): § 15 (6) names "Titel" but not
 * which first place is one. The border after the first place decides as a
 * promotion border; otherwise only with `leagueDeductionTitle` — an open
 * question for the SVW (docs/plans/team-leagues-diff-findings.md, P8).
 */
export function decidingBorders(slots: DecidingBorderSlots, activeCount: number): number[] {
  const borders = new Set<number>();
  const count = (n: number | null | undefined) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0);
  const promotion = count(slots.promotionSlots);
  const relegation = count(slots.relegationSlots);
  if (slots.leagueDeductionTitle) borders.add(1);
  if (promotion > 0) borders.add(promotion);
  if (slots.promotionPlayoff) borders.add(promotion + 1);
  const relegationStart = activeCount - relegation;
  if (relegationStart < activeCount) borders.add(relegationStart);
  if (slots.relegationPlayoff) borders.add(relegationStart - 1);
  return [...borders].filter((b) => b >= 1 && b < activeCount).sort((a, b) => a - b);
}
