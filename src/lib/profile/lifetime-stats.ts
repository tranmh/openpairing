/**
 * Lifetime / cross-tournament statistics for a player profile.
 *
 * Pure functions over a list of `LifetimeGame` records. Caller is
 * responsible for assembling the records (typically by walking
 * `Pairing` and `BoardPairing` joins per `aggregateTournaments`).
 */

export interface LifetimeGame {
  tournamentId: string;
  /** null when the game was a BYE / forfeit-only */
  opponentName: string | null;
  /** 0 means unrated; treated as ineligible for win-rate-by-band */
  opponentRating: number;
  isWhite: boolean;
  /** 1 = win, 0.5 = draw, 0 = loss */
  score: 0 | 0.5 | 1;
}

export interface RatingBandStats {
  label: "<1500" | "1500–1799" | "1800–2099" | "2100+";
  min: number;
  max: number;
  total: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number; // (wins + 0.5 * draws) / total
}

const BANDS: ReadonlyArray<{
  label: RatingBandStats["label"];
  min: number;
  max: number;
}> = [
  { label: "<1500", min: 0, max: 1499 },
  { label: "1500–1799", min: 1500, max: 1799 },
  { label: "1800–2099", min: 1800, max: 2099 },
  { label: "2100+", min: 2100, max: Number.POSITIVE_INFINITY },
];

export function winRateByBand(games: LifetimeGame[]): RatingBandStats[] {
  if (games.length === 0) return [];
  const buckets = BANDS.map((b) => ({
    ...b,
    total: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    winRate: 0,
  }));
  for (const g of games) {
    if (g.opponentRating <= 0) continue; // unrated opponent
    const band = buckets.find((b) => g.opponentRating >= b.min && g.opponentRating <= b.max);
    if (!band) continue;
    band.total++;
    if (g.score === 1) band.wins++;
    else if (g.score === 0.5) band.draws++;
    else band.losses++;
  }
  for (const b of buckets) {
    b.winRate = b.total > 0 ? (b.wins + 0.5 * b.draws) / b.total : 0;
  }
  return buckets.filter((b) => b.total > 0);
}

export interface ColorBalanceEntry {
  tournamentId: string;
  whiteShare: number;
  total: number;
}

export function colorBalanceByTournament(games: LifetimeGame[]): ColorBalanceEntry[] {
  const map = new Map<string, { white: number; total: number }>();
  for (const g of games) {
    const cur = map.get(g.tournamentId) ?? { white: 0, total: 0 };
    cur.total++;
    if (g.isWhite) cur.white++;
    map.set(g.tournamentId, cur);
  }
  return Array.from(map.entries()).map(([tournamentId, { white, total }]) => ({
    tournamentId,
    whiteShare: total > 0 ? white / total : 0,
    total,
  }));
}

export interface OverallColorBalance {
  totalGames: number;
  whiteCount: number;
  blackCount: number;
  /** whiteCount / totalGames (0 when no games). */
  whiteShare: number;
}

export function overallColorBalance(games: LifetimeGame[]): OverallColorBalance {
  let whiteCount = 0;
  for (const g of games) if (g.isWhite) whiteCount++;
  const totalGames = games.length;
  return {
    totalGames,
    whiteCount,
    blackCount: totalGames - whiteCount,
    whiteShare: totalGames > 0 ? whiteCount / totalGames : 0,
  };
}

export interface OpponentStat {
  name: string;
  count: number;
  wins: number;
  draws: number;
  losses: number;
}

export function topOpponents(games: LifetimeGame[], n: number): OpponentStat[] {
  const map = new Map<string, OpponentStat>();
  for (const g of games) {
    if (!g.opponentName) continue; // skip byes
    const cur = map.get(g.opponentName) ?? {
      name: g.opponentName,
      count: 0,
      wins: 0,
      draws: 0,
      losses: 0,
    };
    cur.count++;
    if (g.score === 1) cur.wins++;
    else if (g.score === 0.5) cur.draws++;
    else cur.losses++;
    map.set(g.opponentName, cur);
  }
  const sorted = Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name);
  });
  return sorted.slice(0, n);
}
