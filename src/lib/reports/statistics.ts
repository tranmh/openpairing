// src/lib/reports/statistics.ts

export interface StatisticsPlayer {
  title: string | null;
  ratingInternational: number;
  ratingNational: number;
  federation: string | null;
  sex: string | null;
  active: boolean;
}

interface RatingStats {
  min: number;
  max: number;
  average: number;
  median: number;
}

export interface TournamentStatistics {
  playerCounts: {
    total: number;
    active: number;
    titled: number;
    ratedFide: number;
    ratedNational: number;
    unrated: number;
    male: number;
    female: number;
  };
  ratingStats: {
    fide: RatingStats | null;
    national: RatingStats | null;
  };
  ratingDistribution: { bucket: string; count: number }[];
  federationBreakdown: { federation: string; count: number }[];
  titleDistribution: { title: string; count: number }[];
}

const RATING_BUCKETS = [
  { label: "<1200", min: 0, max: 1199 },
  { label: "1200-1399", min: 1200, max: 1399 },
  { label: "1400-1599", min: 1400, max: 1599 },
  { label: "1600-1799", min: 1600, max: 1799 },
  { label: "1800-1999", min: 1800, max: 1999 },
  { label: "2000-2199", min: 2000, max: 2199 },
  { label: "2200-2399", min: 2200, max: 2399 },
  { label: "2400-2599", min: 2400, max: 2599 },
  { label: "2600-2799", min: 2600, max: 2799 },
  { label: "2800+", min: 2800, max: Infinity },
];

function computeRatingStats(ratings: number[]): RatingStats | null {
  if (ratings.length === 0) return null;
  const sorted = [...ratings].sort((a, b) => a - b);
  const sum = sorted.reduce((s, r) => s + r, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    average: Math.round(sum / sorted.length),
    median: Math.round(median),
  };
}

/** The sex as entered, read as male / female: the TRF16 letters ("m", "w"), "f", the words in German and English, any case. */
export function sexOf(sex: string | null | undefined): "male" | "female" | null {
  const value = sex?.trim().toLowerCase();
  if (!value) return null;
  if (value === "m" || value === "male" || value === "männlich" || value === "maennlich") return "male";
  if (value === "w" || value === "f" || value === "female" || value === "weiblich") return "female";
  return null;
}

/**
 * The figures of the statistics report (and the FIDE IT3 report). Every
 * figure counts the same players: everybody on the list, withdrawn players
 * included (as the crosstable shows them; FIDE IT3 counts who took part);
 * `active` alone counts the players still in.
 */
export function buildStatistics(players: StatisticsPlayer[]): TournamentStatistics {
  const active = players.filter((p) => p.active);
  const fideRatings = players.filter((p) => p.ratingInternational > 0).map((p) => p.ratingInternational);
  const nationalRatings = players.filter((p) => p.ratingNational > 0).map((p) => p.ratingNational);

  // Rating distribution (FIDE ratings only, all players)
  const distribution = RATING_BUCKETS.map((bucket) => ({
    bucket: bucket.label,
    count: fideRatings.filter((r) => r >= bucket.min && r <= bucket.max).length,
  })).filter((b) => b.count > 0);

  // Federation breakdown
  const fedMap = new Map<string, number>();
  for (const p of players) {
    if (p.federation) {
      fedMap.set(p.federation, (fedMap.get(p.federation) ?? 0) + 1);
    }
  }
  const federationBreakdown = [...fedMap.entries()]
    .map(([federation, count]) => ({ federation, count }))
    .sort((a, b) => b.count - a.count);

  // Title distribution
  const titleMap = new Map<string, number>();
  for (const p of players) {
    const key = p.title ?? "Untitled";
    titleMap.set(key, (titleMap.get(key) ?? 0) + 1);
  }
  const titleDistribution = [...titleMap.entries()]
    .map(([title, count]) => ({ title, count }))
    .sort((a, b) => b.count - a.count);

  return {
    playerCounts: {
      total: players.length,
      active: active.length,
      titled: players.filter((p) => p.title).length,
      ratedFide: fideRatings.length,
      ratedNational: nationalRatings.length,
      unrated: players.filter((p) => p.ratingInternational === 0 && p.ratingNational === 0).length,
      male: players.filter((p) => sexOf(p.sex) === "male").length,
      female: players.filter((p) => sexOf(p.sex) === "female").length,
    },
    ratingStats: {
      fide: computeRatingStats(fideRatings),
      national: computeRatingStats(nationalRatings),
    },
    ratingDistribution: distribution,
    federationBreakdown,
    titleDistribution,
  };
}
