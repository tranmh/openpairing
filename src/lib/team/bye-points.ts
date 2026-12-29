/**
 * What a team bye is worth (`Tournament.matchPointsForBye`, altbach-day
 * FINDING-16): one rule for the team standings and the Swiss team engine.
 *
 * The standings (src/lib/tiebreak/team-context.ts) give a team bye
 * `matchPointsForBye` match points and `pointsForBye` × boards board points
 * — the full board count, also for a team short of players: a bye is not the
 * team's doing, and the stored bye match (`teamByeMatch`, homeScore = boards ×
 * `pointsForBye`) says the same. Its board rows are only the individual
 * record of the players it can seat (one bye result each, never editable), so
 * for a short team their sum is below the team's bye score by design. The
 * same rule as the FIDE Olympiad's bye ("1 matchpoint and 2 gamepoints" for a
 * four-board team, Olympiad Pairing Rules 4.3), scaled by `pointsForBye`
 * (a withdrawn team's bye after its last appearance in a team round robin:
 * nothing, src/lib/tiebreak/withdrawal.ts).
 * The Swiss team engine pairs on match outcomes (TRF results 1 / ½ / 0), so
 * the bye enters its history and its injected score as the outcome those
 * match points stand for: `teamByeEngineScore`. A bye once counted as a win
 * there whatever the setting, while the standings gave it 0 match points.
 *
 * Pure, no imports: the tournament form's schema uses it client-side.
 */

/** `Tournament.pairingsAccordingTo` (the Prisma enum, as plain strings). */
export type TeamScoring = "GAME_POINTS_1_HALF_0" | "MATCH_POINTS_2_1_0" | "GAME_POINTS_3_1_0";

/**
 * The scoring settings of a team tournament: the scoring system and the
 * per-division overrides of a league (docs/plans/team-leagues.md, Phase 2b;
 * Portal64 `mpSieg` / `mpRemis` / `mpVerlust` / `mpVerlustKL`, `mpmodus`
 * "buli"). A NULL override keeps the scoring system's value; the overrides
 * apply to the match-point systems only (under GAME_POINTS_1_HALF_0 a match
 * is worth its board points).
 */
export interface TeamScoringSettings {
  pairingsAccordingTo: TeamScoring | string;
  /** Needed by the "buli" mode (half the boards) only. */
  boardCount?: number;
  leagueMatchPointsWin?: number | null;
  leagueMatchPointsDraw?: number | null;
  leagueMatchPointsLoss?: number | null;
  /** A match lost because the team did not come (no board shows it at the board). */
  leagueMatchPointsForfeitLoss?: number | null;
  /**
   * The "buli" mode: a match is won / drawn / lost by the team's own board
   * points against half the boards (`boardCount` / 2), not against the
   * opponent's — two teams short of players can both lose.
   */
  leagueOutcomeHalfBoards?: boolean | null;
}

/** What a scoring system or `TeamScoringSettings` is given as. */
export type TeamScoringInput = TeamScoring | string | TeamScoringSettings;

/**
 * The one rule a team match is scored by (`computeTeamScore`,
 * src/lib/pairing/converter.ts; standings, progress table, tiebreaks):
 * `values` null = a match is worth its board points (GAME_POINTS_1_HALF_0);
 * `halfBoards` set = the "buli" outcome against half the boards.
 */
export interface TeamScoringRule {
  values: { win: number; draw: number; loss: number; forfeitLoss: number } | null;
  halfBoards: number | null;
}

function systemValues(scoring: string): { win: number; draw: number } | null {
  switch (scoring) {
    case "MATCH_POINTS_2_1_0":
      return { win: 2, draw: 1 };
    case "GAME_POINTS_3_1_0":
      return { win: 3, draw: 1 };
    default:
      return null;
  }
}

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The rule of a scoring system or of a division's settings. */
export function teamScoringRule(input: TeamScoringInput): TeamScoringRule {
  const settings: TeamScoringSettings = typeof input === "string" ? { pairingsAccordingTo: input } : input;
  const base = systemValues(settings.pairingsAccordingTo);
  const boards = settings.boardCount;
  const halfBoards =
    settings.leagueOutcomeHalfBoards && isFiniteNumber(boards) && boards > 0 ? boards / 2 : null;
  if (!base) return { values: null, halfBoards };
  const win = isFiniteNumber(settings.leagueMatchPointsWin) ? settings.leagueMatchPointsWin : base.win;
  const draw = isFiniteNumber(settings.leagueMatchPointsDraw) ? settings.leagueMatchPointsDraw : base.draw;
  const loss = isFiniteNumber(settings.leagueMatchPointsLoss) ? settings.leagueMatchPointsLoss : 0;
  const forfeitLoss = isFiniteNumber(settings.leagueMatchPointsForfeitLoss) ? settings.leagueMatchPointsForfeitLoss : loss;
  return { values: { win, draw, loss, forfeitLoss }, halfBoards };
}

/**
 * A team's match outcome (1 won, ½ drawn, 0 lost) from the board points: its
 * own against the opponent's, or — "buli" mode — against half the boards.
 * A 0–0 match is lost by both teams (never a draw). One rule for the
 * standings, the progress table and the Swiss team engine's history.
 */
export function teamOutcome(rule: TeamScoringRule | null | undefined, ownScore: number, oppScore: number): 0 | 0.5 | 1 {
  const against = rule?.halfBoards ?? oppScore;
  if (ownScore > against) return 1;
  if (ownScore === against && ownScore > 0) return 0.5;
  return 0;
}

/**
 * The match points a team scores in a match: its board points under
 * GAME_POINTS_1_HALF_0, else the rule's value for its outcome — a loss in a
 * match the team did not come to (`forfeited`) is worth `forfeitLoss`.
 */
export function teamMatchPoints(
  rule: TeamScoringRule,
  ownScore: number,
  oppScore: number,
  options: { forfeited?: boolean } = {},
): number {
  if (!rule.values) return ownScore;
  const outcome = teamOutcome(rule, ownScore, oppScore);
  if (outcome === 1) return rule.values.win;
  if (outcome === 0.5) return rule.values.draw;
  return options.forfeited ? rule.values.forfeitLoss : rule.values.loss;
}

/**
 * Match points of a won and of a drawn match (`computeTeamScore`,
 * src/lib/pairing/converter.ts); null for GAME_POINTS_1_HALF_0, where a
 * match is worth its board points. With a division's settings: its values.
 */
export function matchPointValues(scoring: TeamScoringInput): { win: number; draw: number; loss: number } | null {
  const values = teamScoringRule(scoring).values;
  return values ? { win: values.win, draw: values.draw, loss: values.loss } : null;
}

/**
 * The values `matchPointsForBye` may take under a scoring system: a lost,
 * drawn or won match (2/1/0 → 0, 1, 2; 3/1/0 → 0, 1, 3; a division's own
 * match points: its values, those the Int column holds — whole and ≥ 0).
 * Under GAME_POINTS_1_HALF_0 the bye is worth board points: 0..`boardCount`.
 */
export function teamByeMatchPointChoices(scoring: TeamScoringInput, boardCount: number): number[] {
  const mp = matchPointValues(scoring);
  // `matchPointsForBye` is a whole number ≥ 0 (an Int column): a league's
  // half or negative value is no choice of the bye (Phase 2b review finding 8).
  if (mp) {
    const storable = [...new Set([mp.loss, mp.draw, mp.win])].filter((v) => Number.isInteger(v) && v >= 0).sort((a, b) => a - b);
    return storable.length > 0 ? storable : [0];
  }
  return Array.from({ length: Math.max(0, Math.floor(boardCount)) + 1 }, (_, i) => i);
}

/** Whether `value` is one of `teamByeMatchPointChoices`. */
export function isValidTeamByeMatchPoints(value: number, scoring: TeamScoringInput, boardCount: number): boolean {
  return teamByeMatchPointChoices(scoring, boardCount).includes(value);
}

/**
 * The match outcome a team bye stands for in the Swiss team engine (1 = won,
 * ½ = drawn, 0 = lost): the outcome worth `matchPointsForBye` match points.
 * Under GAME_POINTS_1_HALF_0 the bye's board points against the other half of
 * the boards, like a played match. A value between two outcomes (only a
 * scoring system changed afterwards can leave one) counts as the lower one.
 */
export function teamByeEngineScore(settings: TeamScoringSettings & {
  matchPointsForBye: number;
  boardCount: number;
}): 0 | 0.5 | 1 {
  const { matchPointsForBye: value, boardCount } = settings;
  const mp = matchPointValues(settings);
  if (mp) {
    if (value >= mp.win) return 1;
    // A draw worth no more than a loss (a division's own match points): the
    // bye is the lower outcome, a loss (Phase 2b review finding 13).
    if (value >= mp.draw && value > mp.loss) return 0.5;
    return 0;
  }
  if (value * 2 > boardCount) return 1;
  if (value * 2 === boardCount && value > 0) return 0.5;
  return 0;
}
