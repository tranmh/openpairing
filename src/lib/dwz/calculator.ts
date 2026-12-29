// src/lib/dwz/calculator.ts
// Orchestrator for the unofficial DWZ preview.
//   computeDwzSnapshot — final snapshot from a list of evaluable + non-evaluable games.
//   computeDwzHistory  — round-by-round cumulative snapshots for the per-player chart.
// All math delegated to formulas.ts. Forfeits and byes are excluded from W, We, n
// per Wertungsordnung §B.1; unrated players get a first DWZ once they have ≥5
// evaluable games against rated opponents and ≥0.5 points in them (§3.4.1.1),
// corrected per Anhang 1.2.2 (firstDwzRating).

import {
  developmentCoefficient,
  expectedScore,
  deltaR,
  firstDwzRating,
  MIN_GAMES_FOR_FIRST_DWZ,
} from "./formulas";
import type { DwzCalcInput, DwzHistoryRow, DwzSnapshot, OpponentGame } from "./types";

/**
 * Predicate: a game contributes to W / We / n. Forfeits and byes are excluded.
 * For unrated players, the opponent must also have a rating > 0
 * (you can't bootstrap a DWZ off another unrated player).
 */
function isEvaluable(g: OpponentGame, requireRatedOpponent: boolean): boolean {
  if (g.isForfeit || g.isBye) return false;
  if (requireRatedOpponent && g.opponentRating <= 0) return false;
  return true;
}

function emptySnapshot(input: DwzCalcInput): DwzSnapshot {
  return {
    ratingOld: input.ratingOld,
    ratingNew: input.ratingOld,
    delta: 0,
    gamesCounted: 0,
    indexNew: input.indexOld,
    E: 0,
    We: 0,
    W: 0,
    isFirstDwz: false,
    insufficient: true,
  };
}

/**
 * Compute the DWZ snapshot from the cumulative set of games provided.
 * Pass ratingOld=0 for an unrated player; the function then dispatches to
 * the performance-rating bootstrap.
 */
export function computeDwzSnapshot(input: DwzCalcInput): DwzSnapshot {
  const isUnrated = input.ratingOld <= 0;

  if (isUnrated) {
    const ratedGames = input.games.filter((g) => isEvaluable(g, true));
    const W = ratedGames.reduce((s, g) => s + g.score, 0);
    const R1 =
      ratedGames.length >= MIN_GAMES_FOR_FIRST_DWZ
        ? firstDwzRating(ratedGames.map((g) => ({ opponentRating: g.opponentRating, score: g.score })))
        : null;
    if (R1 === null) {
      // Fewer than five games against rated opponents, or five and more
      // with 0 points (§3.4.1.1: at least 0.5 points): no first DWZ. The
      // games are counted, so the "needs five games" notice is shown only
      // while games are missing.
      return ratedGames.length >= MIN_GAMES_FOR_FIRST_DWZ
        ? { ...emptySnapshot(input), gamesCounted: ratedGames.length, W }
        : emptySnapshot(input);
    }
    const We = ratedGames.reduce(
      (s, g) => s + expectedScore(R1, g.opponentRating),
      0,
    );
    return {
      ratingOld: 0,
      ratingNew: R1,
      delta: R1,
      gamesCounted: ratedGames.length,
      indexNew: 1, // §3.4: first DWZ comes with index 1
      E: 0,
      W,
      We,
      isFirstDwz: true,
      insufficient: false,
    };
  }

  // Rated player — straightforward §3.5 path.
  const evaluable = input.games.filter((g) => isEvaluable(g, false));
  if (evaluable.length === 0) {
    return emptySnapshot(input);
  }

  const W = evaluable.reduce((s, g) => s + g.score, 0);
  const We = evaluable.reduce(
    (s, g) => s + expectedScore(input.ratingOld, g.opponentRating),
    0,
  );
  const E = developmentCoefficient({
    rating: input.ratingOld,
    age: input.age,
    indexOld: input.indexOld,
    W,
    We,
  });
  const dr = deltaR({ E, n: evaluable.length, W, We });
  const ratingNew = Math.round(input.ratingOld + dr);

  return {
    ratingOld: input.ratingOld,
    ratingNew,
    delta: ratingNew - input.ratingOld,
    gamesCounted: evaluable.length,
    // The DWZ index counts evaluations (tournaments), not games: one
    // evaluated tournament raises it by one (Wertungsordnung, "Index").
    indexNew: input.indexOld + 1,
    E,
    W,
    We,
    isFirstDwz: false,
    insufficient: false,
  };
}

/**
 * Per-round cumulative history for the chart. Returns one entry per round
 * present in `games` (including bye/forfeit rounds — those contribute a row
 * but do not advance the snapshot).
 *
 * The snapshot in each row reflects all evaluable games up to and including
 * that round.
 *
 * Snapshot semantics:
 *   - rated player, ≥1 evaluable game: full snapshot, insufficient=false
 *   - rated player, only byes/forfeits so far: snapshot=null (no chart point)
 *   - unrated player who has played any rated opponent so far: insufficient
 *     marker snapshot (drives the "—" cell + the "needs ≥5 games" notice)
 *   - unrated player, only byes/forfeits so far: snapshot=null
 *   - unrated player, 5+ evaluable games against rated opps: full first-DWZ snapshot
 */
export function computeDwzHistory(input: DwzCalcInput): DwzHistoryRow[] {
  const sortedRounds = Array.from(
    new Set(input.games.map((g) => g.roundNumber)),
  ).sort((a, b) => a - b);

  const isUnrated = input.ratingOld <= 0;
  const rows: DwzHistoryRow[] = [];

  for (const round of sortedRounds) {
    const upto = input.games.filter((g) => g.roundNumber <= round);
    const snap = computeDwzSnapshot({ ...input, games: upto });
    const thisRoundGame =
      input.games.find((g) => g.roundNumber === round) ?? null;

    let snapshot: typeof snap | null;
    if (snap.gamesCounted > 0 || snap.isFirstDwz) {
      // Real evaluable data — always include.
      snapshot = snap;
    } else if (isUnrated && hasAnyEvaluableGame(upto)) {
      // Unrated player has played some real games but hasn't yet hit the
      // 5-rated-opponent threshold. Carry the insufficient marker so the UI
      // can show "—" and explain "needs ≥5 games".
      snapshot = snap;
    } else {
      // Rated player with no evaluable games yet, or unrated player whose
      // only rounds so far are byes/forfeits. No data point.
      snapshot = null;
    }

    rows.push({
      roundNumber: round,
      snapshot,
      game: thisRoundGame,
    });
  }

  return rows;
}

function hasAnyEvaluableGame(games: OpponentGame[]): boolean {
  return games.some((g) => !g.isForfeit && !g.isBye);
}

/**
 * Should the UI show the "DSB requires ≥5 games to assign a first DWZ" notice?
 *
 * Only when the player is unrated AND has played at least one evaluable game
 * AND still hasn't met the threshold. A rated player with no evaluable games
 * yet is "insufficient" too, but they're not earning a first DWZ — no notice.
 */
export function needsMoreFirstDwzGames(
  snapshot: { insufficient: boolean; isFirstDwz: boolean; gamesCounted: number } | undefined,
  ratingOld: number,
): boolean {
  if (!snapshot) return false;
  if (ratingOld > 0) return false;
  if (snapshot.isFirstDwz) return false;
  // Five games and more without a first DWZ: the games are there, the
  // points are not (§3.4.1.1) — more games is not what is missing.
  if (snapshot.gamesCounted >= MIN_GAMES_FOR_FIRST_DWZ) return false;
  return snapshot.insufficient;
}

/**
 * Should the UI show the "no first DWZ without at least half a point" notice?
 * An unrated player with five or more games against opponents with a DWZ
 * and no first DWZ: the games are there, the points are not (§3.4.1.1:
 * "mindestens 0,5 Punkte").
 */
export function firstDwzNeedsPoints(
  snapshot: { insufficient: boolean; isFirstDwz: boolean; gamesCounted: number } | undefined,
  ratingOld: number,
): boolean {
  if (!snapshot) return false;
  if (ratingOld > 0) return false;
  if (snapshot.isFirstDwz) return false;
  return snapshot.insufficient && snapshot.gamesCounted >= MIN_GAMES_FOR_FIRST_DWZ;
}
