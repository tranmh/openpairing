// src/lib/fide/elo-change.ts
// Official FIDE Elo rating change per the FIDE Rating Regulations (B.02).
//   ΔR = K · Σ(W − We)
// where W/We are on the normalized 1/0.5/0 chess scale (NOT the tournament's
// points-scoring system), We is read per game from the discrete Table 8.1a
// (`src/lib/fide/fide-tables.ts`, conformance-tested against the handbook),
// and K is the player's K-factor. Mirrors the structure of the DWZ preview in
// src/lib/dwz/calculator.ts.
//
// B.02 rules implemented here (handbook.fide.com/chapter/B022024, fetched
// 2026-07-07 — see elo-change-rating-cap.test.ts for the pinned wording):
//  - Table 8.1a lookup: We per game comes from the discrete rating-difference
//    table, not the continuous logistic curve (Art. 8.3 / Table 8.1a).
//  - 400-point rule (Art. 8.3.1): a rating difference of more than 400 points
//    is counted as a difference of 400 points per game. The cap does not apply
//    to players rated 2650 and above (uncapped for 2650+ since Oct 2025); we
//    key the exemption on the rating of the player being rated (`ratingOld`).
//  - Rounding (Art. 8.5): We is read per game from Table 8.1a (two decimals),
//    (W − We) is summed over all rated games with full fractional precision,
//    and ΔR = K · Σ(W − We) is rounded to the nearest whole number ONCE at the
//    published-rating boundary (Math.round — FIDE publishes integer ratings).
//    There is NO per-game rounding: rounding each game's K·(W − We) would
//    drift from the official sum by up to n/2 points. The unrounded value is
//    kept in `deltaRaw` for report surfaces that print fractions.
//  - K-factor derivation (Art. 8.4): available as the opt-in helper
//    `deriveKFactor` — callers that know a player's career history can derive
//    K; everyone else keeps the "explicit K wins, DEFAULT_K fallback" contract.

import { getExpectedScore } from "./fide-tables";

/** FIDE default K when a player's K-factor is unknown (B.02 Art. 8.4: K = 20). */
export const DEFAULT_K = 20;

/** B.02 Art. 8.3.1 — per-game rating-difference cap ("400-point rule"). */
export const RATING_DIFF_CAP = 400;

/**
 * B.02 Art. 8.3.1 — the 400-point rule does not apply to players rated 2650+
 * (in force since Oct 2025).
 */
export const RATING_DIFF_CAP_EXEMPT_FROM = 2650;

/**
 * Expected score of a player rated `ratingOwn` against `opponentRating`, per
 * B.02: Table 8.1a lookup on the rating difference, with the 400-point rule
 * applied per game (unless the player being rated is 2650+).
 */
export function expectedScoreB02(
  ratingOwn: number,
  opponentRating: number,
): number {
  let dp = ratingOwn - opponentRating;
  if (ratingOwn < RATING_DIFF_CAP_EXEMPT_FROM) {
    if (dp > RATING_DIFF_CAP) dp = RATING_DIFF_CAP;
    else if (dp < -RATING_DIFF_CAP) dp = -RATING_DIFF_CAP;
  }
  return getExpectedScore(dp);
}

export interface EloGame {
  /** Opponent's FIDE Elo (start-of-tournament preferred). */
  opponentRating: number;
  /** Player's score in this game, normalized to 1 / 0.5 / 0. */
  score: number;
  /** Forfeit win/loss/double-forfeit — excluded. */
  isForfeit: boolean;
  /** Bye of any kind / unplayed — excluded. */
  isBye: boolean;
  /** Round number (1-indexed). Only needed for the round-by-round history. */
  roundNumber?: number;
  /** Opponent's display name — only used to enrich the chart tooltip. */
  opponentName?: string;
}

export interface EloCalcInput {
  /** Player's FIDE Elo Ro. 0 / null means the player is FIDE-unrated. */
  ratingOld: number;
  /** Player's K-factor (Player.kFactor). null/0 → DEFAULT_K. */
  kFactor: number | null;
  games: EloGame[];
}

export interface EloSnapshot {
  ratingOld: number;
  ratingNew: number;
  /** ratingNew - ratingOld (ΔR rounded once, per B.02 Art. 8.5). */
  delta: number;
  /** ΔR = K · Σ(W − We) before the final rounding (report surfaces print this). */
  deltaRaw: number;
  /** n — number of evaluable (played, FIDE-rated-opponent) games. */
  gamesCounted: number;
  /** Actual score over evaluable games (0-1 scale). */
  W: number;
  /** Expected score over evaluable games (Table 8.1a, 400-point rule applied). */
  We: number;
  /** K-factor applied. */
  K: number;
  /**
   * True when no change could be computed: the player has no FIDE Elo, or no
   * evaluable games against FIDE-rated opponents. UI shows "—".
   */
  insufficient: boolean;
}

/**
 * Compute the FIDE Elo change per B.02 from the cumulative set of games.
 * Forfeits, byes and FIDE-unrated opponents are excluded (only games played
 * over the board against rated opponents are rated — B.02 Art. 8.2).
 */
export function computeEloChange(input: EloCalcInput): EloSnapshot {
  const K = input.kFactor && input.kFactor > 0 ? input.kFactor : DEFAULT_K;

  const insufficient: EloSnapshot = {
    ratingOld: input.ratingOld,
    ratingNew: input.ratingOld,
    delta: 0,
    deltaRaw: 0,
    gamesCounted: 0,
    W: 0,
    We: 0,
    K,
    insufficient: true,
  };

  // A FIDE-unrated player gets no Elo change (no Ro to adjust).
  if (input.ratingOld <= 0) return insufficient;

  const evaluable = input.games.filter(
    (g) => !g.isForfeit && !g.isBye && g.opponentRating > 0,
  );
  if (evaluable.length === 0) return insufficient;

  const W = evaluable.reduce((s, g) => s + g.score, 0);
  const We = evaluable.reduce(
    (s, g) => s + expectedScoreB02(input.ratingOld, g.opponentRating),
    0,
  );
  const deltaRaw = K * (W - We);
  // Single final rounding at the published-rating boundary (B.02 Art. 8.5).
  const delta = Math.round(deltaRaw);

  return {
    ratingOld: input.ratingOld,
    ratingNew: input.ratingOld + delta,
    delta,
    deltaRaw,
    gamesCounted: evaluable.length,
    W,
    We,
    K,
    insufficient: false,
  };
}

// --- K-factor derivation (B.02 Art. 8.4) ---

export interface DeriveKFactorInput {
  /** Date of birth — needed for the junior rule; omit when unknown. */
  birthDate?: Date | null;
  /** Player's current published rating. */
  currentRating: number;
  /** Career rated-game count; omit when unknown (the new-player rule is skipped). */
  gamesPlayed?: number | null;
  /** True once ANY published rating reached 2400 (K = 10 forever after). */
  everReached2400?: boolean;
  /** Reference date for the under-18 check. Defaults to "now". */
  asOf?: Date;
}

/** Full years between `birthDate` and `asOf`. */
function ageInYears(birthDate: Date, asOf: Date): number {
  let age = asOf.getFullYear() - birthDate.getFullYear();
  const beforeBirthday =
    asOf.getMonth() < birthDate.getMonth() ||
    (asOf.getMonth() === birthDate.getMonth() &&
      asOf.getDate() < birthDate.getDate());
  if (beforeBirthday) age--;
  return age;
}

/**
 * Derive a player's K-factor per B.02 Art. 8.4. Opt-in: we don't always know a
 * player's career history, so existing callers keep the "explicit K wins,
 * DEFAULT_K fallback" contract and never call this automatically.
 *
 *  - K = 10 once a published rating of at least 2400 has ever been reached —
 *    it stays 10 even if the rating later drops below 2400.
 *  - K = 40 for a player new to the rating list, until the completion of
 *    events with a total of 30 rated games.
 *  - K = 40 for juniors (under 18) as long as their rating remains under 2300.
 *  - K = 20 otherwise.
 */
export function deriveKFactor(input: DeriveKFactorInput): number {
  if (input.everReached2400 || input.currentRating >= 2400) return 10;
  if (input.gamesPlayed != null && input.gamesPlayed < 30) return 40;
  if (input.birthDate) {
    const age = ageInYears(input.birthDate, input.asOf ?? new Date());
    if (age < 18 && input.currentRating < 2300) return 40;
  }
  return DEFAULT_K;
}

/** Per-round entry for the Elo history chart. */
export interface EloHistoryRow {
  roundNumber: number;
  /** Cumulative snapshot through this round. null until the first evaluable game. */
  snapshot: EloSnapshot | null;
  /** This round's game (for the tooltip). null on byes/forfeits. */
  game: EloGame | null;
}

/**
 * Round-by-round cumulative Elo-change history. Mirrors computeDwzHistory:
 * one row per round present in `games`; the snapshot reflects all evaluable
 * games up to and including that round, or null when none yet.
 */
export function computeEloHistory(input: EloCalcInput): EloHistoryRow[] {
  const sortedRounds = Array.from(
    new Set(input.games.map((g) => g.roundNumber ?? 0)),
  ).sort((a, b) => a - b);

  const rows: EloHistoryRow[] = [];
  for (const round of sortedRounds) {
    const upto = input.games.filter((g) => (g.roundNumber ?? 0) <= round);
    const snap = computeEloChange({ ...input, games: upto });
    const game = input.games.find((g) => g.roundNumber === round) ?? null;
    rows.push({
      roundNumber: round,
      snapshot: snap.insufficient ? null : snap,
      game,
    });
  }
  return rows;
}
