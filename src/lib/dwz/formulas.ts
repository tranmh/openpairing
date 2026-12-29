// src/lib/dwz/formulas.ts
// Pure DWZ math per DSB Wertungsordnung §3 + Anhang 1.2.
// References:
//   https://www.schachbund.de/wertungsordnung-3-berechnungsregeln-des-dwz-wertungssystems.html
//   https://www.schachbund.de/wertungsordnung-anhang-1-besondere-berechnungsverfahren/articles/wertungsordnung-anhang-12-die-ermittlung-des-entwicklungskoeffizienten-e.html
// Logistic /400 expected-score approximation per Wikipedia & DeWiki, matches FIDE.
// E is rounded to integer per Anhang 1.2.

/**
 * Expected score per game.
 * We_i = 1 / (1 + 10^((R_opp - R_player) / 400)).
 */
export function expectedScore(
  ratingPlayer: number,
  ratingOpponent: number,
): number {
  return 1 / (1 + Math.pow(10, (ratingOpponent - ratingPlayer) / 400));
}

/**
 * Age bracket constant J for E0 = (R/1000)^4 + J.
 * Wertungsordnung Anhang 1.2:
 *   J = 5  for age ≤ 20
 *   J = 10 for 21 ≤ age ≤ 25
 *   J = 15 for age ≥ 26
 * Unknown age (null) → adult bracket (most conservative).
 */
export function ageBracketJ(age: number | null): number {
  if (age === null) return 15;
  if (age <= 20) return 5;
  if (age <= 25) return 10;
  return 15;
}

/** E0 = (R/1000)^4 + J. */
export function baseE0(rating: number, age: number | null): number {
  return Math.pow(rating / 1000, 4) + ageBracketJ(age);
}

/**
 * Acceleration factor fB.
 * Applied only for age < 20 with W > We:
 *   fB = clamp(R/2000, 0.5, 1.0)
 * Otherwise fB = 1.
 */
export function accelerationFactor(args: {
  age: number | null;
  rating: number;
  W: number;
  We: number;
}): number {
  if (args.age === null || args.age >= 20) return 1;
  if (args.W <= args.We) return 1;
  const raw = args.rating / 2000;
  if (raw < 0.5) return 0.5;
  if (raw > 1.0) return 1.0;
  return raw;
}

/**
 * Braking term SBr.
 * Applied only for R < 1300 with W < We:
 *   SBr = e^((1300 - R)/150) - 1
 * Otherwise SBr = 0.
 */
export function brakingValue(args: {
  rating: number;
  W: number;
  We: number;
}): number {
  if (args.rating >= 1300) return 0;
  if (args.W >= args.We) return 0;
  return Math.exp((1300 - args.rating) / 150) - 1;
}

/**
 * Development coefficient E.
 *   E = E0 · fB + SBr, rounded to integer.
 * Constraints:
 *   E ≥ 5 always.
 *   if SBr = 0:
 *     index 1..5 → E ≤ 5 × index   (genuinely new player, few evaluations)
 *     index > 5  → E ≤ 30          (experienced player)
 *     index ≤ 0  → E ≤ 30          (established rated player, index unknown)
 *   if SBr > 0: E ≤ 150
 *
 * indexOld ≤ 0 means the DWZ index was never imported (Player.dwzIndex null →
 * 0 upstream). Reaching this function at all implies rating>0 — a genuinely
 * unrated/new player is routed through the performance-rating bootstrap in the
 * calculator and never lands here. So an unknown index on a rated player means
 * "established, index just unavailable" and must use the experienced cap (30),
 * NOT the new-player cap of 5. Capping at 5 inflates ΔR ~4× and produced the
 * impossible "+276 after three games" previews (see formulas.regression-276).
 *
 * The conservative 5×index cap is preserved only when a real small index
 * (1..5) is actually provided.
 */
export function developmentCoefficient(args: {
  rating: number;
  age: number | null;
  indexOld: number;
  W: number;
  We: number;
}): number {
  const E0 = baseE0(args.rating, args.age);
  const fB = accelerationFactor({
    age: args.age,
    rating: args.rating,
    W: args.W,
    We: args.We,
  });
  const SBr = brakingValue({ rating: args.rating, W: args.W, We: args.We });

  const raw = E0 * fB + SBr;
  let E = Math.round(raw);

  // Floor.
  if (E < 5) E = 5;

  // Ceiling depends on SBr.
  if (SBr === 0) {
    // index ≤ 0 ⇒ established rated player whose index wasn't imported ⇒
    // experienced cap (30). A real small index 1..5 keeps the new-player cap.
    const cap =
      args.indexOld >= 1 && args.indexOld <= 5 ? 5 * args.indexOld : 30;
    if (E > cap) E = cap;
  } else {
    if (E > 150) E = 150;
  }

  return E;
}

/** ΔR = 800 × (W - We) / (E + n). */
export function deltaR(args: {
  E: number;
  n: number;
  W: number;
  We: number;
}): number {
  return (800 * (args.W - args.We)) / (args.E + args.n);
}

/**
 * The rating R that solves Σ We(R) = W against the given opponents, searched
 * in [avgOpp − 800, avgOpp + 800] (unrounded, no floor). A 0 % / 100 % score
 * has no interior solution: pinned to avgOpp ∓ 800. NaN for no games.
 */
export function iteratedPerformance(
  games: { opponentRating: number; score: number }[],
): number {
  const n = games.length;
  if (n === 0) return Number.NaN;
  const W = games.reduce((s, g) => s + g.score, 0);
  const avgOpp = games.reduce((s, g) => s + g.opponentRating, 0) / n;
  if (W <= 0) return avgOpp - 800;
  if (W >= n) return avgOpp + 800;
  let lo = avgOpp - 800;
  let hi = avgOpp + 800;
  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    const We = games.reduce((s, g) => s + expectedScore(mid, g.opponentRating), 0);
    if (We < W) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Performance rating (used by the player report).
 *
 * The iteration of {@link iteratedPerformance}, then the old first-DWZ floor:
 *
 *     Rn = 700 + Ri / 8     for Ri ≤ 800
 *     Rn = Ri               otherwise
 *
 * Returns 0 for an empty games array; never returns negative. The first DWZ
 * of the preview no longer uses this floor: see {@link firstDwzRating}.
 *
 * This is the real, iterative **FIDE expected-score equation** — not the
 * simplified linear 400-point rule. See `linearPerformanceRating` in
 * `src/lib/rankings/perf-gap.ts` for that cheaper heuristic (used for the
 * "underrated-player detector" ranking metric) and why both exist.
 */
export function performanceRating(
  games: { opponentRating: number; score: number }[],
): number {
  if (games.length === 0) return 0;
  const Ri = iteratedPerformance(games);
  const Rn = Ri <= 800 ? 700 + Ri / 8 : Ri;
  return Math.max(0, Math.round(Rn));
}

/** Korrektur-Faktor r of the first DWZ (Wertungsordnung, Anhang 1.2.1: default 0.08). */
export const FIRST_DWZ_CORRECTION_FACTOR = 0.08;

/** Minimum games against opponents with a DWZ for a first DWZ (Wertungsordnung 3.4.1.1). */
export const MIN_GAMES_FOR_FIRST_DWZ = 5;

/** Minimum points in those games for a first DWZ (Wertungsordnung 3.4.1.1: "mindestens 0,5 Punkte"). */
export const MIN_POINTS_FOR_FIRST_DWZ = 0.5;

/**
 * Erst-DWZ-Korrektur (Wertungsordnung 3.4.4.2 and Anhang 1.2.2), r = 0.08:
 *
 *     R1 = Ri                       for Ri ≥ 2000
 *     R1 = Ri + r·(2000 − Ri)       for 1100 ≤ Ri < 2000
 *     R1 = 1100 + 9·r·Ri / 11       for Ri ≤ 1100 (a negative Ri counts as 0)
 *
 * so 1100 is the lowest first DWZ. Unrounded.
 */
export function correctFirstDwz(Ri: number): number {
  const r = FIRST_DWZ_CORRECTION_FACTOR;
  if (Ri >= 2000) return Ri;
  if (Ri >= 1100) return Ri + r * (2000 - Ri);
  return 1100 + (9 * r * Math.max(0, Ri)) / 11;
}

/**
 * The first DWZ of an unrated player from their games against opponents with
 * a DWZ (Wertungsordnung 3.4), or null when the player does not get one:
 * fewer than 5 such games, or less than 0.5 points in them (3.4.1.1).
 *
 * A 100 % score adds a fictitious draw against the opponents' average Rc
 * (3.4.1.3), so the iteration has a solution. The iteration value Ri is
 * corrected per Anhang 1.2.2 ({@link correctFirstDwz}) and rounded.
 *
 * The DSB iterates all first-DWZ players of a tournament together
 * (Gesamtiteration, Anhang 1.1) and counts stored Restpartien; the preview
 * iterates one player against the opponents' ratings of this tournament.
 */
export function firstDwzRating(
  games: { opponentRating: number; score: number }[],
): number | null {
  if (games.length < MIN_GAMES_FOR_FIRST_DWZ) return null;
  const W = games.reduce((s, g) => s + g.score, 0);
  if (W < MIN_POINTS_FOR_FIRST_DWZ) return null;
  const iterated =
    W >= games.length
      ? [...games, { opponentRating: games.reduce((s, g) => s + g.opponentRating, 0) / games.length, score: 0.5 }]
      : games;
  return Math.round(correctFirstDwz(iteratedPerformance(iterated)));
}
