/**
 * The **underrated-player detector** metric — how far a player's actual
 * tournament results on this platform outrun their published DWZ:
 *
 *   Tperf      = round(avg(opponentRating) + 400 · (W − L) / n)
 *   dwzPerfGap = Tperf − publishedDwz
 *
 * A large positive gap means the games say the player is stronger than the
 * (slower-moving) rating list — one rating-evaluation cycle before a fresh
 * import can show it. `n` counts only games actually played over the board
 * (wins/draws/losses) against a *rated* opponent, over the rolling
 * PERF_WINDOW_MONTHS window, standard time control only.
 *
 * `400 · (W − L) / n ≡ 400 · (2·scorePercent − 1)`, the exact formula
 * `calculatePerformance` (src/lib/tiebreak/performance.ts) uses, including the
 * ±400 bound at a clean sweep / whitewash (it falls out of the identity — no
 * explicit cap needed).
 *
 * This module is the pure-TS source of truth for the metric; the set-based SQL
 * in refresh-rankings.ts mirrors it 1:1 and the rebuild integration test pins
 * the two together — the same role age-adjusted.ts plays for its cohort_median
 * CTE. Being db-free, it is safe to import from Client Components.
 */

/** Minimum rated, played games in the window before a gap is materialized. */
export const MIN_PERF_GAMES = 10;

/** Rolling window (months) of platform games the gap is computed over. */
export const PERF_WINDOW_MONTHS = 12;

export interface PerfInput {
  /** Sum of opponent ratings over rated, played games only. */
  sumOpponentRating: number;
  wins: number;
  draws: number;
  losses: number;
}

/**
 * Tournament performance rating `round(avg(opp) + 400·(W−L)/n)`, or null when
 * fewer than MIN_PERF_GAMES qualifying games exist (`n = W + D + L`). Draws move
 * neither W nor L, so an all-draws record returns exactly `round(avg)`.
 *
 * This is the simplified **linear 400-point rule** (Elo's linear
 * approximation), not the real FIDE expected-score equation — see
 * `performanceRating` in `src/lib/dwz/formulas.ts`, which iteratively solves
 * We(R) = W instead. The two are deliberately different algorithms serving
 * different purposes: this one is a cheap, closed-form "underrated-player
 * detector" heuristic; the other is the DWZ-accurate unrated-player rating.
 */
export function linearPerformanceRating(input: PerfInput): number | null {
  const n = input.wins + input.draws + input.losses;
  if (n < MIN_PERF_GAMES) return null;
  const avg = input.sumOpponentRating / n;
  const wl = input.wins - input.losses;
  return Math.round(avg + (400 * wl) / n);
}

/**
 * `Tperf − publishedDwz`, or null when the performance rating is null (too few
 * games) or the player has no published DWZ. Negative gaps (results below the
 * rating) are preserved, never clamped — underperformance is information too.
 */
export function perfGap(
  input: PerfInput,
  publishedDwz: number | null | undefined,
): number | null {
  if (publishedDwz == null) return null;
  const tperf = linearPerformanceRating(input);
  if (tperf === null) return null;
  return tperf - publishedDwz;
}
