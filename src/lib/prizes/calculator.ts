export interface PrizeInput {
  place: number;
  amount: number;
}

export interface StandingEntry {
  playerId: string;
  rank: number;
  /**
   * The points the player is ranked by. Players on equal points
   * ("punktgleich") share prizes under HORT and EQUAL_SPLIT. `null` when the
   * ranking has no score (a place decided in a bracket): then only players
   * sharing a rank share.
   */
  score: number | null;
  /**
   * Optional: players share only within the same group. A final ranking
   * across stages passes the exit stage, so equal points from two different
   * stages are never pooled.
   */
  tieGroup?: string;
}

export interface PrizeResult {
  playerId: string;
  place: number;
  amount: number;
}

export type SplitMethod = "HORT" | "NO_SPLIT" | "EQUAL_SPLIT";

/** How shared prizes are rounded (`Tournament.prizeRounding`, D6.2). */
export type PrizeRounding = "CENT" | "WHOLE";
export const PRIZE_ROUNDINGS = ["CENT", "WHOLE"] as const;

/** Whether one player may win several prizes (`Tournament.prizeDoublePrizes`, D6.3). */
export type DoublePrizes = "NONE" | "ALLOWED";
export const DOUBLE_PRIZES = ["NONE", "ALLOWED"] as const;

export interface CalculateOptions {
  /** Default CENT (shares in cents, the behaviour before the setting). */
  rounding?: PrizeRounding;
}

/** Whether two neighbouring standings rows share their prizes. */
function sameTieGroup(a: StandingEntry, b: StandingEntry): boolean {
  if ((a.tieGroup ?? null) !== (b.tieGroup ?? null)) return false;
  if (a.score === null || b.score === null) return a.score === null && b.score === null && a.rank === b.rank;
  return a.score === b.score;
}

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * Pay the configured place prizes from a ranking (in standings order).
 *
 * A prize belongs to its PLACE, not to its position in the prize list: the
 * n-th player in the standings can only win the prize configured for place n.
 * A place without a prize row (the arbiter deleted the 3rd prize, leaving
 * 1, 2, 4) pays nothing; it does not hand the 4th prize to the 3rd player.
 *
 * - NO_SPLIT: the n-th player gets the place-n prize (tiebreak order decides).
 * - EQUAL_SPLIT: players on equal points pool the prizes of the places they
 *   occupy and share the pool equally.
 * - HORT (Hort system, de.wikipedia.org/wiki/Hort-System; SwissChess
 *   "Hort-Rechner"): each player gets half of the prize of the place the
 *   tiebreaks gave them; the other half of the prizes of all places the
 *   point-equal group occupies is shared equally among the group. A player
 *   equal on points with nobody gets the full prize. Players tied on points
 *   AND every tiebreak (a shared rank) share their place-halves equally.
 *
 * A group that reaches past the last prize shares with all its players (the
 * unpaid places add nothing to the pool). Amounts are in cents; the sum paid
 * to a group always equals the sum of its prizes: the cents left by rounding
 * down go one each to the higher-placed players first.
 *
 * Rounding WHOLE (D6.2): every share is rounded down to whole currency units
 * and the units left over go one each to the higher-placed players of the
 * group — the cent rule one level up. When the group's prize sum is itself
 * not whole (prizes of 100.50), the cents beyond the last whole unit go to
 * the highest-placed player of the group, so the group is still paid exactly
 * the sum of its prizes. A prize that is not shared is paid as configured
 * (rounding never changes it).
 */
export function calculatePrizes(
  standings: StandingEntry[],
  prizes: PrizeInput[],
  method: SplitMethod,
  options: CalculateOptions = {},
): PrizeResult[] {
  const unit = options.rounding === "WHOLE" ? 100 : 1;
  if (prizes.length === 0 || standings.length === 0) return [];

  const prizeByPlace = new Map<number, number>();
  for (const prize of prizes) prizeByPlace.set(prize.place, prize.amount);
  const lastPrizePlace = Math.max(...prizeByPlace.keys());
  const results: PrizeResult[] = [];

  if (method === "NO_SPLIT") {
    for (let i = 0; i < standings.length && i + 1 <= lastPrizePlace; i++) {
      const place = i + 1;
      const amount = prizeByPlace.get(place);
      if (amount === undefined) continue;
      results.push({ playerId: standings[i].playerId, place, amount });
    }
    return results;
  }

  // A group standing on places i+1 .. j shares the prizes of exactly those
  // places.
  let i = 0;
  while (i < standings.length && i + 1 <= lastPrizePlace) {
    let j = i + 1;
    while (j < standings.length && sameTieGroup(standings[j - 1], standings[j])) j++;
    const group = standings.slice(i, j);
    const n = group.length;

    // Prize of each position in cents (0 for a place without a prize).
    const placeCents: number[] = [];
    let pool = 0;
    let hasPrize = false;
    for (let place = i + 1; place <= j; place++) {
      const amount = prizeByPlace.get(place);
      if (amount !== undefined) hasPrize = true;
      const cents = amount === undefined ? 0 : toCents(amount);
      placeCents.push(cents);
      pool += cents;
    }

    if (hasPrize) {
      // Each share as an exact fraction numerator / denominator (cents).
      const shares: { num: number; den: number }[] = [];
      if (method === "HORT") {
        let k = 0;
        while (k < n) {
          let m = k + 1;
          while (m < n && group[m].rank === group[k].rank) m++;
          const size = m - k;
          let subSum = 0;
          for (let x = k; x < m; x++) subSum += placeCents[x];
          // subSum / (2·size) + pool / (2·n)
          for (let x = k; x < m; x++) shares.push({ num: subSum * n + pool * size, den: 2 * size * n });
          k = m;
        }
      } else {
        for (let x = 0; x < n; x++) shares.push({ num: pool, den: n });
      }
      const cents = shares.map((s) => Math.floor(s.num / (s.den * unit)) * unit);
      let left = pool - cents.reduce((a, b) => a + b, 0);
      for (let x = 0; left >= unit && x < n; x++, left -= unit) cents[x] += unit;
      // WHOLE with a prize sum that is not whole: the odd cents to the
      // highest-placed player of the group.
      if (left > 0) cents[0] += left;
      group.forEach((player, x) => {
        results.push({ playerId: player.playerId, place: player.rank, amount: cents[x] / 100 });
      });
    }

    i = j;
  }

  return results;
}

/** One category with its prizes (a `CategoryConfig` row's `prizeAmounts`). */
export interface CategoryPrizeInput {
  categoryId: string;
  /** The 1st, 2nd, … prize of the category (non-increasing). */
  amounts: readonly number[];
  /** The players the category takes (`playerMatchesCategory`). */
  eligible: ReadonlySet<string>;
}

/** One category prize; `playerId` null = nobody eligible was left for it. */
export interface CategoryPrizeResult {
  categoryId: string;
  /** 1 = the category's first prize. */
  place: number;
  amount: number;
  playerId: string | null;
}

export interface AwardOptions extends CalculateOptions {
  /** Default NONE. */
  doublePrizes?: DoublePrizes;
}

export interface AwardResult {
  /** The place prizes (players who chose a higher category prize left out). */
  main: PrizeResult[];
  category: CategoryPrizeResult[];
}

interface CategoryAward {
  categoryId: string;
  categoryIndex: number;
  place: number;
  amount: number;
}

/**
 * Pay the place prizes and the category prizes (D6.3).
 *
 * Category prizes are never split: the k-th prize of a category goes to the
 * k-th player of the ranking the category takes (the ranking's tiebreaks
 * decide; players tied on everything keep the ranking's order).
 *
 * - ALLOWED: place prizes as `calculatePrizes`; every category independently
 *   (one player can win a place prize and several category prizes).
 * - NONE ("Keine Doppelpreise"): a player receives one prize, the higher one,
 *   compared on the amount actually received (after the split and the
 *   rounding); on equal amounts the place prize. The arbiter's procedure by
 *   hand: go down the place list from rank 1. At each player who is eligible
 *   for a category prize still open, take the highest such prize (equal
 *   amounts: the category listed first, then its 1st prize before its 2nd)
 *   and compare it with the player's place prize as it stands at that moment
 *   — the players above already decided (those who took a category prize
 *   instead of a place prize have left the place list), everyone below still
 *   in it. A higher category prize wins: the player takes it and, if they
 *   held a place prize, leaves the place list, so their place prize passes
 *   down (a tie group can change: p4 leaving a 2-player Hort tie gives p3 the
 *   full prize). Otherwise the player keeps the place prize and the category
 *   prize stays open for the players below. A decision is never revisited.
 *   With a fixed place list this is the same as handing the category prizes
 *   out from the highest amount down, each to the best-ranked eligible player
 *   who wants it. It differs from "everybody re-decides until nothing
 *   changes" only where that has no answer: a tie group whose shares move
 *   when a lower member leaves can make the re-decisions cycle (a player
 *   would take the place prize back, which sends the next one to the
 *   category prize, which brings the first one back, …). Going down the list
 *   once gives the answer an arbiter writes by hand.
 *
 *   Why the result is always valid and the loop ends: there is one pass over
 *   the standings (n steps, each a bounded `calculatePrizes`), no fixed-point
 *   iteration. The left set only grows, every category prize is handed out
 *   at most once and to at most one player, and every player takes at most
 *   one. The place prizes returned are `calculatePrizes` of the final list
 *   without the players who left it — so every amount is a configured prize
 *   or a share of one, each tie group is paid exactly the sum of its prizes,
 *   and nobody who left the list holds a place prize. A player who stays on
 *   the list never holds a category prize; a player who holds a category
 *   prize either left the list or had no place prize when reached (and
 *   cannot get one later: players below leaving move nobody up past them and
 *   a tie group without a prize place keeps none).
 *
 * A category prize nobody eligible is left for stays unawarded
 * (`playerId: null`).
 */
export function awardPrizes(
  standings: StandingEntry[],
  prizes: PrizeInput[],
  method: SplitMethod,
  categories: readonly CategoryPrizeInput[],
  options: AwardOptions = {},
): AwardResult {
  const calcOptions: CalculateOptions = { rounding: options.rounding };
  const awards: CategoryAward[] = [];
  categories.forEach((category, categoryIndex) => {
    category.amounts.forEach((amount, k) => {
      awards.push({ categoryId: category.categoryId, categoryIndex, place: k + 1, amount });
    });
  });
  const eligibleOf = new Map(categories.map((c) => [c.categoryId, c.eligible]));

  if (options.doublePrizes === "ALLOWED") {
    const category: CategoryPrizeResult[] = [];
    for (const c of categories) {
      const ranked = standings.filter((s) => c.eligible.has(s.playerId));
      c.amounts.forEach((amount, k) => {
        category.push({ categoryId: c.categoryId, place: k + 1, amount, playerId: ranked[k]?.playerId ?? null });
      });
    }
    return { main: calculatePrizes(standings, prizes, method, calcOptions), category };
  }

  // Highest amount first; equal amounts by category order, then place.
  const order = [...awards].sort(
    (a, b) => b.amount - a.amount || a.categoryIndex - b.categoryIndex || a.place - b.place,
  );
  const toCategoryResults = (assigned: ReadonlyMap<CategoryAward, string>): CategoryPrizeResult[] =>
    awards.map((a) => ({ categoryId: a.categoryId, place: a.place, amount: a.amount, playerId: assigned.get(a) ?? null }));

  const left = new Set<string>();
  const payMain = () =>
    calculatePrizes(
      standings.filter((s) => !left.has(s.playerId)),
      prizes,
      method,
      calcOptions,
    );

  const assigned = new Map<CategoryAward, string>();
  const seen = new Set<string>();
  for (const s of standings) {
    if (seen.has(s.playerId)) continue;
    seen.add(s.playerId);
    // `order` is highest first: the first open prize the player is eligible
    // for is the best one they can take.
    const best = order.find((a) => !assigned.has(a) && eligibleOf.get(a.categoryId)!.has(s.playerId));
    if (!best) continue;
    let placePrize: number | undefined;
    for (const r of payMain()) if (r.playerId === s.playerId) placePrize = (placePrize ?? 0) + r.amount;
    if (placePrize !== undefined && best.amount <= placePrize) continue;
    assigned.set(best, s.playerId);
    if (placePrize !== undefined) left.add(s.playerId);
  }
  const main = payMain();
  return { main, category: toCategoryResults(assigned) };
}
