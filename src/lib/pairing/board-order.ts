/**
 * Pure helper to order pairings for display so that board 1 holds the
 * highest-standing players, per the FIDE/DSB convention.
 *
 * Sort rule:
 *   1. Real pairings before byes.
 *   2. Among real pairings (and among byes), descending by the maximum
 *      `scoreOf` of the pairing's players (the leading score group).
 *   3. Ties broken ascending by the minimum `rankOf` (better = lower
 *      starting rank number) of the pairing's players.
 *
 * In round 1 every score is 0, so the rule degrades cleanly to ordering by
 * starting rank. The function is pure and deterministic — it never mutates
 * its input and performs no I/O. It only RE-ORDERS the entries; it never
 * changes who is paired or who receives a bye.
 */
import { teamOutcome, type TeamScoringRule } from "@/lib/team/bye-points";
export interface OrderPairingsOptions<T> {
  /** Player IDs participating in a pairing (1 for a bye, 2 for a game). */
  idsOf: (p: T) => string[];
  /** Pre-round (cumulative) score for a player ID. */
  scoreOf: (id: string) => number;
  /** Starting rank for a player ID — lower is stronger/better. */
  rankOf: (id: string) => number;
  /** Optional predicate identifying byes, which are always sorted last. */
  isBye?: (p: T) => boolean;
}

/**
 * A prior-round pairing carrying enough information to attribute display
 * points. White-perspective encoding matches `gameResultToScore`.
 */
export interface DisplayScorePairing {
  whitePlayerId: string | null;
  blackPlayerId: string | null;
  result: string | null;
}

/** Result values that have NOT yet been decided — they contribute no points. */
const UNDECIDED_RESULTS = new Set<string>(["NOT_PLAYED", ""]);

/**
 * White-perspective score for a single decided result. Mirrors
 * `gameResultToScore` but is kept local so this helper has no dependency on
 * the Prisma client (pure, unit-testable in isolation).
 */
function whitePointsFor(result: string | null): number {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
    case "BYE":
      return 1;
    case "DRAW":
    case "DRAW_FORFEIT":
    case "HALF_POINT_BYE":
      return 0.5;
    default:
      // BLACK_WIN, BLACK_WIN_FORFEIT, DOUBLE_FORFEIT, ZERO_POINT_BYE,
      // NOT_PLAYED, null → white earns nothing.
      return 0;
  }
}

/**
 * Black-perspective score for a decided game. Not `1 - white`: a
 * DOUBLE_FORFEIT scores 0 for BOTH players (mirrors `gameResultToBlackScore`),
 * otherwise black would be seated a full point too high next round.
 */
function blackPointsFor(result: string | null): number {
  if (result === "DOUBLE_FORFEIT") return 0;
  return 1 - whitePointsFor(result);
}

/**
 * Build a cumulative per-player score map for BOARD-ORDER DISPLAY purposes.
 *
 * Unlike the pairing engine's game history (which is keyed off COMPLETED
 * rounds only), board ordering must reflect every point a player has actually
 * earned so far. A prior round whose results are entered but whose round
 * `status` has not flipped to COMPLETED (e.g. still PAIRED / IN_PROGRESS) must
 * still feed into the seating, otherwise a low-scoring pairing can be seated
 * above a high-scoring one. This counts every pairing carrying a DECIDED
 * `result`, regardless of the owning round's status.
 *
 * Pure: no I/O, no mutation of inputs.
 */
export function cumulativeDisplayScores(
  rounds: { pairings: DisplayScorePairing[] }[]
): Map<string, number> {
  const scores = new Map<string, number>();
  const add = (id: string, points: number) =>
    scores.set(id, (scores.get(id) ?? 0) + points);

  for (const round of rounds) {
    for (const p of round.pairings) {
      // Skip undecided games entirely — they award nothing and we never want
      // to "credit" a 0 that masks a missing result.
      if (p.result === null || UNDECIDED_RESULTS.has(p.result)) continue;
      const whitePoints = whitePointsFor(p.result);
      if (p.whitePlayerId) add(p.whitePlayerId, whitePoints);
      // Only credit black when a real opponent exists (byes have no black).
      if (p.blackPlayerId) add(p.blackPlayerId, blackPointsFor(p.result));
    }
  }

  return scores;
}

/**
 * A prior-round TEAM pairing carrying match scores. A bye is encoded as one
 * side's `teamId` being null. `homeScore`/`awayScore` are board points; a match
 * is "decided" once either side has any board points.
 */
export interface TeamDisplayPairing {
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
}

/**
 * Build a cumulative MATCH-point map for team board-order DISPLAY (1 for a
 * match win, 0.5 for a drawn match, `byeScore` for a bye). Symmetric across
 * home/away: a bye counts whether the surviving team sits on the home OR the
 * away side. Counts every prior round carrying entered results regardless of
 * round status, for the same reason as {@link cumulativeDisplayScores}. A
 * match without board points on either side (0–0) adds nothing: not entered
 * yet, or lost by both teams (`teamMatchOutcome`, converter.ts).
 *
 * `byeScore` is the outcome a team bye stands for in the Swiss team engine and
 * the standings (`teamByeEngineScore`, src/lib/team/bye-points.ts), so the
 * seating order ranks a team on the score it is paired on. Default 1 (a bye
 * worth a won match).
 *
 * Pure: no I/O, no mutation of inputs.
 */
export function cumulativeTeamDisplayScores(
  rounds: { teamPairings: TeamDisplayPairing[] }[],
  teamIds: string[],
  byeScore: number = 1,
  /**
   * The division's scoring rule (`teamScoringRule`, src/lib/team/bye-points.ts):
   * its "buli" outcome against half the boards (Phase 2b review finding 13)
   * — the outcome the engine pairs on. Absent = board points against the
   * opponent's.
   */
  rule?: TeamScoringRule | null,
): Map<string, number> {
  const scores = new Map<string, number>(teamIds.map((id) => [id, 0]));
  const add = (id: string, points: number) => {
    if (scores.has(id)) scores.set(id, (scores.get(id) ?? 0) + points);
  };

  for (const round of rounds) {
    for (const tp of round.teamPairings) {
      if (tp.homeTeamId && tp.awayTeamId) {
        // A match without board points on either side scores nothing (not
        // entered yet, or lost by both): `teamOutcome` gives 0 to both.
        add(tp.homeTeamId, teamOutcome(rule, tp.homeScore, tp.awayScore));
        add(tp.awayTeamId, teamOutcome(rule, tp.awayScore, tp.homeScore));
      } else if (tp.homeTeamId) {
        add(tp.homeTeamId, byeScore); // home-side bye
      } else if (tp.awayTeamId) {
        add(tp.awayTeamId, byeScore); // away-side bye (was previously dropped)
      }
    }
  }

  return scores;
}

export function orderPairingsForDisplay<T>(
  pairings: T[],
  opts: OrderPairingsOptions<T>
): T[] {
  const { idsOf, scoreOf, rankOf, isBye } = opts;

  const keyed = pairings.map((pairing, index) => {
    const ids = idsOf(pairing);
    const scores = ids.map(scoreOf);
    const ranks = ids.map(rankOf);
    const maxScore = scores.length > 0 ? Math.max(...scores) : 0;
    const minRank =
      ranks.length > 0 ? Math.min(...ranks) : Number.MAX_SAFE_INTEGER;
    return {
      pairing,
      index, // stable tiebreaker
      bye: isBye ? isBye(pairing) : false,
      maxScore,
      minRank,
    };
  });

  keyed.sort((a, b) => {
    // Byes always go last.
    if (a.bye !== b.bye) return a.bye ? 1 : -1;
    // Higher leading score first.
    if (a.maxScore !== b.maxScore) return b.maxScore - a.maxScore;
    // Better (lower) starting rank first.
    if (a.minRank !== b.minRank) return a.minRank - b.minRank;
    // Stable fallback to preserve original engine order.
    return a.index - b.index;
  });

  return keyed.map((k) => k.pairing);
}
