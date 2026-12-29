import type { GameResult, PairingsAccordingTo, SortingDisplay } from "@/generated/prisma/client";
import type { PairingPlayer, PastGame } from "./types";
import { effectiveRating } from "./rating-snapshot";
import { applyUnratedPolicy, type UnratedPolicy } from "./unrated";
import { getScoreForWhite } from "@/lib/tiebreak/score";
import { teamMatchUnplayed, type TeamCreditBoard } from "@/lib/tiebreak/withdrawal";
import {
  teamMatchPoints,
  teamOutcome,
  teamScoringRule,
  type TeamScoringInput,
  type TeamScoringRule,
} from "@/lib/team/bye-points";

/**
 * Map Prisma GameResult enum to numeric score from white's perspective.
 * Unknown values score 0. Also the TRF export's points column.
 *
 * Equal to tiebreak/score.ts `getScoreForWhite` on the default 1-½-0 scale,
 * but deliberately not merged: that one takes a scoring scale and its black
 * counterpart differs (see gameResultToBlackScore). Pinned in
 * src/lib/__tests__/score-equivalence.test.ts.
 */
export function gameResultToScore(result: GameResult): number {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
    case "BYE":
      return 1;
    case "DRAW":
    case "DRAW_FORFEIT":
    case "HALF_POINT_BYE":
      return 0.5;
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
    case "DOUBLE_FORFEIT":
    case "ZERO_POINT_BYE":
    case "NOT_PLAYED":
      return 0;
    default:
      return 0;
  }
}

/**
 * Pick the appropriate rating for a player based on tournament's sortingDisplay.
 * An unknown value falls back to `DEFAULT_SORTING_DISPLAY` (NAT_THEN_INT_RATING).
 */
export function getPlayerRating(
  ratingNational: number,
  ratingInternational: number,
  sortingDisplay: SortingDisplay
): number {
  switch (sortingDisplay) {
    case "NATIONAL_RATING":
    case "NATIONAL_RATING_ONLY":
      return ratingNational;
    case "INTERNATIONAL_RATING":
    case "INTERNATIONAL_RATING_ONLY":
      return ratingInternational;
    case "INT_THEN_NAT_RATING":
      return ratingInternational > 0 ? ratingInternational : ratingNational;
    case "RATING_MAX":
      return Math.max(ratingNational, ratingInternational);
    case "NAT_THEN_INT_RATING":
    default:
      // Unknown/missing value → DEFAULT_SORTING_DISPLAY (NAT_THEN_INT_RATING,
      // src/lib/player-sorting.ts), matching the Prisma column default and
      // the seeding sort key.
      return ratingNational > 0 ? ratingNational : ratingInternational;
  }
}

/**
 * Convert Prisma player records to PairingPlayer format.
 */
export function playersToPairingInput(
  players: {
    id: string;
    ratingNational: number;
    ratingInternational: number;
    ratingNationalAtStart?: number | null;
    ratingInternationalAtStart?: number | null;
    active?: boolean;
  }[],
  sortingDisplay: SortingDisplay,
  policy?: UnratedPolicy | null,
): PairingPlayer[] {
  return players.map((p) => {
    const raw = effectiveRating(
      {
        ratingNational: p.ratingNational,
        ratingInternational: p.ratingInternational,
        ratingNationalAtStart: p.ratingNationalAtStart ?? null,
        ratingInternationalAtStart: p.ratingInternationalAtStart ?? null,
      },
      sortingDisplay,
    );
    return {
      id: p.id,
      rating: applyUnratedPolicy(raw, policy),
      ...(p.active === false ? { withdrawn: true } : {}),
    };
  });
}

/**
 * Map Prisma GameResult enum to black's numeric score (from black's
 * perspective). Not simply 1 - gameResultToScore: DOUBLE_FORFEIT and
 * NOT_PLAYED score 0 for BOTH players. Unknown values score 0.
 *
 * Differs from tiebreak/score.ts `getScoreForBlack` on HALF_POINT_BYE (0 here,
 * the draw value there); see src/lib/__tests__/score-equivalence.test.ts.
 */
export function gameResultToBlackScore(result: GameResult): number {
  switch (result) {
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return 1;
    case "DRAW":
    case "DRAW_FORFEIT":
      return 0.5;
    default:
      return 0;
  }
}

/**
 * Results of a game with an opponent that was not played over the board
 * (FIDE C.04.2 Art. 3.4 / 3.5: no colour, the two may meet again). The engine
 * TRF writes them as TRF16 `+` / `-` (RISK-004). NOT_PLAYED is not one: it is
 * a game without a result yet — in a round still under way (the regenerate
 * history) it will be played, so it keeps counting as a meeting with colours.
 */
const UNPLAYED_GAME_RESULTS: ReadonlySet<GameResult> = new Set<GameResult>([
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
]);

/**
 * Convert Prisma pairing records to PastGame format for the engine.
 * Each inner array is one round's games. A game with an opponent decided
 * without play carries `unplayed: true` (forfeits, double forfeit, "½–½
 * without play"); a bye row (no black player) and a game without a result
 * (NOT_PLAYED) never do.
 */
export function roundsToPastGames(
  rounds: {
    pairings: {
      whitePlayerId: string;
      blackPlayerId: string | null;
      result: GameResult;
    }[];
  }[]
): PastGame[][] {
  return rounds.map((round) =>
    round.pairings.map((p) => ({
      white: p.whitePlayerId,
      black: p.blackPlayerId ?? "",
      result: gameResultToScore(p.result),
      blackScore: gameResultToBlackScore(p.result),
      ...(p.blackPlayerId && UNPLAYED_GAME_RESULTS.has(p.result) ? { unplayed: true } : {}),
    }))
  );
}

/**
 * Determine the bye GameResult based on tournament's pointsForBye setting.
 */
export function getByeResult(pointsForBye: number): "BYE" | "HALF_POINT_BYE" | "ZERO_POINT_BYE" {
  if (pointsForBye >= 1) return "BYE";
  if (pointsForBye >= 0.5) return "HALF_POINT_BYE";
  return "ZERO_POINT_BYE";
}

/**
 * Standings points an individual player actually receives for a bye configured
 * at `byeValue`, under the active points-scoring system.
 *
 * The stored bye is a bucket (full / half / zero → BYE / HALF_POINT_BYE /
 * ZERO_POINT_BYE), and the awarded points then scale with `pairingsAccordingTo`
 * — so a full bye is worth 1 under 1/½/0 but 3 under 3/1/0. The form uses this
 * to show the user what a typed `byeValue` is worth, since the two are on
 * different scales. Team byes scale by board count instead (see
 * `team-context.ts`) and are not covered here.
 */
export function effectiveByePoints(
  byeValue: number,
  pairingsAccordingTo: PairingsAccordingTo | null | undefined,
): number {
  return getScoreForWhite(getByeResult(byeValue), pairingsAccordingTo);
}

/**
 * Build Pairing creation rows for players who have an ExcludedRound entry on this round
 * (player-requested "announced bye"). The result is the bye GameResult derived from
 * tournament.pointsForRequestedBye — typically HALF_POINT_BYE.
 */
export function buildExcludedRoundPairings(args: {
  excludedPlayerIds: string[];
  startBoardNumber: number;
  byeResult: GameResult;
  roundId: string;
}): Array<{
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: null;
  result: GameResult;
  roundId: string;
}> {
  return args.excludedPlayerIds.map((playerId, i) => ({
    boardNumber: args.startBoardNumber + i,
    whitePlayerId: playerId,
    blackPlayerId: null,
    result: args.byeResult,
    roundId: args.roundId,
  }));
}

/**
 * The outcome of a team match for one side, from the board points: 1 won,
 * ½ drawn, 0 lost. A match is drawn only when both teams scored the same
 * board points and some were scored: a 0–0 (every board a double forfeit or
 * not played — neither team turned up) is lost by both teams, as in the
 * Bundesliga rule "1 Mannschaftspunkt [für] genau 4 Brettpunkte" (half the
 * boards; SchachBLeV TO 16.2) and the FIDE Olympiad's "technical loss" for
 * both sides. One rule for the standings (`computeTeamScore`), the progress
 * table, the team Sonneborn-Berger, and the Swiss team engine's history and
 * scores (`teamRoundsToPastGames`).
 */
export function teamMatchOutcome(
  ownScore: number,
  oppScore: number,
  scoring?: TeamScoringInput | TeamScoringRule,
): 0 | 0.5 | 1 {
  return teamOutcome(scoring === undefined ? null : asRule(scoring), ownScore, oppScore);
}

function asRule(scoring: TeamScoringInput | TeamScoringRule): TeamScoringRule {
  return typeof scoring === "object" && "values" in scoring && "halfBoards" in scoring
    ? scoring
    : teamScoringRule(scoring as TeamScoringInput);
}

/**
 * Compute match points earned by the home team for a single match
 * (`teamMatchOutcome`: a 0–0 match is lost by both teams). `scoring` is the
 * scoring system or a division's scoring settings / rule (per-division match
 * points, the "buli" mode; src/lib/team/bye-points.ts — the one definition);
 * `forfeited`: the home team did not come (a loss is worth the rule's
 * `forfeitLoss`).
 */
export function computeTeamScore(
  homeScore: number,
  awayScore: number,
  scoring: PairingsAccordingTo | TeamScoringInput | TeamScoringRule,
  options: { forfeited?: boolean } = {},
): number {
  return teamMatchPoints(asRule(scoring), homeScore, awayScore, options);
}

/**
 * The members a team's engine rating averages: the first `boardCount` members
 * in board order that can be seated (withdrawn players — `player.active ===
 * false` — skipped, the next one moves up), as the lineup seats them
 * (`seatableMembers`, team-board-generator.ts). Also the unrated-lottery check.
 */
export function teamRatingMembers<M extends { boardNumber: number; player: { active?: boolean } }>(
  members: readonly M[],
  boardCount: number,
): M[] {
  return members
    .filter((m) => m.player.active !== false)
    .sort((a, b) => a.boardNumber - b.boardNumber)
    .slice(0, Math.max(0, boardCount));
}

/**
 * Convert teams to PairingPlayer format for the engine.
 * Each team becomes a virtual player with the average rating of the players
 * it can seat on boards 1..`boardCount`: the lineup's rule (`seatableMembers`,
 * team-board-generator.ts) — a withdrawn player (`player.active === false`)
 * is skipped and the next member in board order moves up.
 */
export function teamsToPairingInput(
  teams: {
    id: string;
    withdrawn?: boolean;
    members: {
      boardNumber: number;
      player: {
        ratingNational: number;
        ratingInternational: number;
        ratingNationalAtStart?: number | null;
        ratingInternationalAtStart?: number | null;
        /** `Player.active`; false = withdrawn, never seated. Absent = active. */
        active?: boolean;
      };
    }[];
  }[],
  boardCount: number,
  sortingDisplay: SortingDisplay,
  policy?: UnratedPolicy | null,
): PairingPlayer[] {
  return teams.map((team) => {
    const eligibleMembers = teamRatingMembers(team.members, boardCount);
    const totalRating = eligibleMembers.reduce((sum, m) => {
      const raw = effectiveRating(
        {
          ratingNational: m.player.ratingNational,
          ratingInternational: m.player.ratingInternational,
          ratingNationalAtStart: m.player.ratingNationalAtStart ?? null,
          ratingInternationalAtStart: m.player.ratingInternationalAtStart ?? null,
        },
        sortingDisplay,
      );
      return sum + applyUnratedPolicy(raw, policy);
    }, 0);
    const avgRating = eligibleMembers.length > 0 ? Math.round(totalRating / eligibleMembers.length) : 0;
    return { id: team.id, rating: avgRating, ...(team.withdrawn ? { withdrawn: true } : {}) };
  });
}

/**
 * Convert completed team rounds to PastGame format.
 * Each team pairing becomes a game with 1/0.5/0 (`teamMatchOutcome`: a 0–0
 * match is a loss for both teams, TRF result 0 on both sides);
 * a bye is `byeScore`, the outcome `matchPointsForBye` stands for
 * (`teamByeEngineScore`, src/lib/team/bye-points.ts — altbach-day FINDING-16).
 *
 * A match one team (or both) did not come to (`teamMatchUnplayed`: no board
 * shows the team at the board; without board rows, a 0–0) carries
 * `unplayed: true`, as an individual forfeit does (C.04.2 Art. 3.4 / 3.5: no
 * colour, the two teams may be paired again). Read only when the round
 * passes `boardPairings`.
 */
export function teamRoundsToPastGames(
  rounds: {
    teamPairings: {
      homeTeamId: string;
      awayTeamId: string | null;
      homeScore: number;
      awayScore: number;
      boardPairings?: readonly TeamCreditBoard[];
    }[];
  }[],
  byeScore: number,
  /** The division's scoring (the "buli" outcome); absent: own against the opponent's board points. */
  scoring?: TeamScoringInput | TeamScoringRule,
): PastGame[][] {
  const rule = scoring === undefined ? null : asRule(scoring);
  return rounds.map((round) =>
    round.teamPairings.map((tp) => {
      if (tp.awayTeamId === null) {
        return { white: tp.homeTeamId, black: "", result: byeScore };
      }
      const match = { ...tp, boardPairings: tp.boardPairings ?? [] };
      const unplayed =
        tp.boardPairings !== undefined &&
        (teamMatchUnplayed(match, tp.homeTeamId) || teamMatchUnplayed(match, tp.awayTeamId));
      return {
        white: tp.homeTeamId,
        black: tp.awayTeamId,
        result: teamOutcome(rule, tp.homeScore, tp.awayScore),
        // Not 1 − result: a 0–0 match is lost by both teams (as an individual
        // DOUBLE_FORFEIT, `gameResultToBlackScore`), and in the "buli" mode
        // two short teams can both lose.
        blackScore: teamOutcome(rule, tp.awayScore, tp.homeScore),
        ...(unplayed ? { unplayed: true } : {}),
      };
    })
  );
}
