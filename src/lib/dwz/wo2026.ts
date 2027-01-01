/**
 * The DWZ by the regulation in force: Wertungsordnung des Deutschen
 * Schachbundes, edition 2026 (https://www.schachbund.de/wertungsordnung.html,
 * WO_2026.pdf; the numbers below are its sections). Pure. Checked with the
 * example tournament of its Anhang 3.1 (`__tests__/wo2026.test.ts`).
 *
 * An estimate from one player's games (Anhang 3.3): opponents without a DWZ
 * are left out, and the special rating of an opponent playing far above their
 * DWZ (3.6.3) is not known here.
 */

export interface RatedGame {
  opponent: number;
  /** 1, 0.5 or 0. */
  score: number;
}

/** 4.x: no DWZ below this one (3.5.2). */
export const MIN_DWZ = 1100;
/** 3.4.1.1: games against rated opponents for a first DWZ. */
export const FIRST_DWZ_GAMES = 5;

/** The normal distribution function, to 1.5e-7 (Abramowitz / Stegun 7.1.26). */
function normal(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** 3.3.1: the expected score at a difference D; standard deviation 200·√2. */
export const expected = (difference: number): number => normal(difference / (200 * Math.SQRT2));

/** 3.3.2: the expected points against these opponents. */
export const expectedPoints = (own: number, games: readonly RatedGame[]): number => games.reduce((sum, g) => sum + expected(own - g.opponent), 0);

/** Anhang 1.3: the basic values by index 1..10 and above. */
const K0 = {
  young: [60, 60, 48, 46, 44, 42, 40, 38, 36, 34, 32],
  adult: [60, 60, 44, 42, 40, 38, 36, 34, 32, 30, 28],
  strong: [60, 60, 41, 39, 37, 35, 33, 31, 29, 27, 25],
};

export interface DevelopmentFactor {
  /** Anhang 1.3: the basic value. */
  base: number;
  /** Success bonus a. */
  bonus: number;
  /** Brake factor b. */
  brake: number;
  k: number;
}

/**
 * 3.5.1 and Anhang 1.3. `age`: reached in the year the tournament ends;
 * `index`: the number of evaluations so far.
 */
export function developmentFactor(dwz: number, index: number, age: number, points: number, expectedScore: number): DevelopmentFactor {
  const row = age <= 25 ? (dwz < 2200 ? K0.young : K0.strong) : dwz < 2000 ? K0.adult : K0.strong;
  const base = row[Math.min(Math.max(index, 1), 11) - 1];
  const success = points >= expectedScore;
  const bonus = !success ? 0 : age <= 20 ? Math.max(0, (2000 - dwz) / 30) : dwz < 1600 ? 4 : 0;
  const brake = !success && dwz < 1600 ? (dwz + 800) / 2400 : 1;
  return { base, bonus, brake, k: Math.min(80, Math.round((base * brake + bonus) * 10) / 10) };
}

/** The rating at which the expected points are the points made (3.4.4.1, 3.6.2: what the iteration ends at). */
function balance(games: readonly RatedGame[], points: number): number {
  let [low, high] = [-3000, 6000];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (expectedPoints(middle, games) < points) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

const pointsOf = (games: readonly RatedGame[]) => games.reduce((sum, g) => sum + g.score, 0);

/** A score of 100 % gets a drawn game against the average opponent added (3.4.1.3, 3.6.2). */
function performanceOf(games: readonly RatedGame[]): number | null {
  const points = pointsOf(games);
  if (games.length === 0 || points === 0) return null;
  if (points < games.length) return balance(games, points);
  const average = Math.round(games.reduce((sum, g) => sum + g.opponent, 0) / games.length);
  return balance([...games, { opponent: average, score: 0.5 }], points + 0.5);
}

/** 3.6: the performance; null below five games or without a point. */
export function performance(games: readonly RatedGame[]): number | null {
  const value = games.length >= FIRST_DWZ_GAMES ? performanceOf(games) : null;
  return value === null ? null : Math.round(value);
}

/** 3.4.4.2 and Anhang 1.2.2: the first DWZ from the end of the iteration. */
export function correctFirstDwz(value: number): number {
  const rounded = Math.round(value);
  if (rounded >= 2000) return rounded;
  if (rounded > MIN_DWZ) return Math.round(rounded + 0.08 * (2000 - rounded));
  return Math.round(MIN_DWZ + (9 * 0.08 * Math.max(0, rounded)) / 11);
}

export interface DwzPlayer {
  /** 0: none. */
  dwz: number;
  index: number;
  /** The age reached in the year the tournament ends. */
  age: number;
}

export type DwzEstimate =
  | { kind: "changed"; before: number; after: number; change: number; games: number; points: number; expected: number; factor: DevelopmentFactor }
  | { kind: "first"; after: number; games: number; points: number }
  /** No DWZ yet: too few games against rated opponents, or no point in them. */
  | { kind: "none"; games: number; points: number };

/** The DWZ after these games; games against opponents without a DWZ do not count. */
export function estimateDwz(player: DwzPlayer, played: readonly RatedGame[]): DwzEstimate {
  const games = played.filter((g) => g.opponent > 0);
  const points = pointsOf(games);
  if (player.dwz <= 0) {
    const value = games.length >= FIRST_DWZ_GAMES ? performanceOf(games) : null;
    return value === null ? { kind: "none", games: games.length, points } : { kind: "first", after: correctFirstDwz(value), games: games.length, points };
  }
  const we = expectedPoints(player.dwz, games);
  const factor = developmentFactor(player.dwz, player.index, player.age, points, we);
  const after = games.length === 0 ? player.dwz : Math.max(MIN_DWZ, Math.round(player.dwz + factor.k * (points - we)));
  return { kind: "changed", before: player.dwz, after, change: after - player.dwz, games: games.length, points, expected: we, factor };
}
