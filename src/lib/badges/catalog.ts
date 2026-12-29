import type { BadgeType } from "@/generated/prisma/client";

export interface BadgeMeta {
  type: BadgeType;
  /**
   * PER_TOURNAMENT: earned in one finished tournament, payload
   * `{ tournamentId }`; revoked by the next sync when a corrected result no
   * longer earns it. CUMULATIVE: earned over a career, payload `{}`; never
   * revoked (src/lib/badges/award.ts).
   */
  category: "PER_TOURNAMENT" | "CUMULATIVE";
  /**
   * Cumulative badges: tournaments / games needed. PERFECT_SCORE and
   * NO_FORFEITS: the games over the board the tournament must have had for
   * the player (MIN_GAMES_PER_TOURNAMENT_BADGE). Also the `{count}` of the
   * badge's translated description.
   */
  threshold?: number;
  /**
   * Detected and awarded (src/lib/badges/detect.ts) and shown with a
   * translated title / description (`badges.<TYPE>`). The others stay in the
   * enum for later detectors and are listed nowhere.
   */
  shipped: boolean;
}

/**
 * The games over the board a per-tournament badge needs (PERFECT_SCORE,
 * NO_FORFEITS): one constant, so both read the same minimum.
 */
export const MIN_GAMES_PER_TOURNAMENT_BADGE = 5;

/** In display order: the shipped ones first. */
export const BADGE_CATALOG: Record<BadgeType, BadgeMeta> = {
  PERFECT_SCORE: {
    type: "PERFECT_SCORE",
    category: "PER_TOURNAMENT",
    threshold: MIN_GAMES_PER_TOURNAMENT_BADGE,
    shipped: true,
  },
  NO_FORFEITS: {
    type: "NO_FORFEITS",
    category: "PER_TOURNAMENT",
    threshold: MIN_GAMES_PER_TOURNAMENT_BADGE,
    shipped: true,
  },
  IRON_PLAYER_10: { type: "IRON_PLAYER_10", category: "CUMULATIVE", threshold: 10, shipped: true },
  IRON_PLAYER_25: { type: "IRON_PLAYER_25", category: "CUMULATIVE", threshold: 25, shipped: true },
  IRON_PLAYER_50: { type: "IRON_PLAYER_50", category: "CUMULATIVE", threshold: 50, shipped: true },
  CENTURION: { type: "CENTURION", category: "CUMULATIVE", threshold: 100, shipped: true },
  COMEBACK_KID: { type: "COMEBACK_KID", category: "PER_TOURNAMENT", shipped: false },
  GIANT_SLAYER: { type: "GIANT_SLAYER", category: "PER_TOURNAMENT", shipped: false },
  MARATHON_GAME: { type: "MARATHON_GAME", category: "PER_TOURNAMENT", shipped: false },
  CLUB_CHAMPION: { type: "CLUB_CHAMPION", category: "PER_TOURNAMENT", shipped: false },
  DWZ_NORM: { type: "DWZ_NORM", category: "PER_TOURNAMENT", shipped: false },
  COLOR_BALANCED: { type: "COLOR_BALANCED", category: "PER_TOURNAMENT", shipped: false },
  RIVALRY_WON: { type: "RIVALRY_WON", category: "CUMULATIVE", threshold: 3, shipped: false },
  STREAK: { type: "STREAK", category: "CUMULATIVE", threshold: 4, shipped: false },
  TEAM_CARRIER: { type: "TEAM_CARRIER", category: "PER_TOURNAMENT", shipped: false },
};

/** The badge types that are awarded and shown, in display order. */
export const SHIPPED_BADGE_TYPES: BadgeType[] = Object.values(BADGE_CATALOG)
  .filter((b) => b.shipped)
  .map((b) => b.type);

export function isShippedBadge(type: BadgeType): boolean {
  return BADGE_CATALOG[type]?.shipped === true;
}
