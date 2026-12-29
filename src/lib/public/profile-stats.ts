import { formatDwzWithIndex } from "@/lib/dwz/format";

/** Current ratings keyed by list type, as the profile surfaces resolve them.
 *  Structurally compatible with the embed picker's ratings input. */
export interface ProfileRatings {
  DWZ?: number | null;
  FIDE_STANDARD?: number | null;
  FIDE_RAPID?: number | null;
  FIDE_BLITZ?: number | null;
}

/** Game activity on THIS site (aggregated over consenting tournaments). */
export interface ProfileActivity {
  tournaments: number;
  games: number;
  wins: number;
  draws: number;
}

export interface CurrentRatings {
  ratings: ProfileRatings;
  /** DWZ evaluation index ("1874 - 63"); null when unknown. */
  dwzIndex: number | null;
}

export type StatTileId =
  | "dwz"
  | "elo"
  | "rapid"
  | "blitz"
  | "tournaments"
  | "games"
  | "wins"
  | "winRate";

export interface ProfileStatTile {
  /** Stable React key / test hook. */
  id: StatTileId;
  /** i18n namespace the page must translate `labelKey` in. */
  ns: "ratingLookup" | "playerProfile";
  labelKey: string;
  value: string | number;
}

/** A rating of 0 means "no rating" throughout the imports (see
 *  formatDwzWithIndex and the badge loader's `rating > 0` filter). */
export function isRated(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

const RATING_TYPES = ["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const;

/**
 * Current ratings for the profile page: the merged rating-list entry (the
 * published lists) wins per type; the last imported history point fills types
 * the entry lacks. History alone remains for profiles with no list backing.
 */
export function mergeCurrentRatings(
  entry: { ratings: ProfileRatings; dwzIndex: number | null } | null,
  history: CurrentRatings,
): CurrentRatings {
  const ratings: ProfileRatings = {};
  for (const type of RATING_TYPES) {
    const value = isRated(entry?.ratings[type])
      ? entry?.ratings[type]
      : isRated(history.ratings[type])
        ? history.ratings[type]
        : undefined;
    if (value !== undefined) ratings[type] = value;
  }
  return { ratings, dwzIndex: entry?.dwzIndex ?? history.dwzIndex ?? null };
}

/** Win rate with draws counted as half a point; "—" without games. */
export function formatWinRate(activity: ProfileActivity): string {
  if (activity.games <= 0) return "—";
  return `${Math.round(((activity.wins + activity.draws / 2) / activity.games) * 100)}%`;
}

/**
 * The stats-strip tiles for every profile kind, additively:
 * - any known rating → the four rating tiles (missing ones "—"), and
 * - any tournament activity here → the four activity tiles after them.
 * A profile with neither still gets the zeroed activity tiles so the strip is
 * never empty.
 */
export function buildProfileStatTiles(input: {
  ratings: ProfileRatings;
  dwzIndex: number | null;
  activity: ProfileActivity;
}): ProfileStatTile[] {
  const { ratings, dwzIndex, activity } = input;
  const tiles: ProfileStatTile[] = [];

  if (RATING_TYPES.some((type) => isRated(ratings[type]))) {
    tiles.push(
      {
        id: "dwz",
        ns: "ratingLookup",
        labelKey: "colDwz",
        value: formatDwzWithIndex(ratings.DWZ, dwzIndex),
      },
      { id: "elo", ns: "ratingLookup", labelKey: "colElo", value: ratings.FIDE_STANDARD ?? "—" },
      { id: "rapid", ns: "ratingLookup", labelKey: "colRapid", value: ratings.FIDE_RAPID ?? "—" },
      { id: "blitz", ns: "ratingLookup", labelKey: "colBlitz", value: ratings.FIDE_BLITZ ?? "—" },
    );
  }

  if (activity.tournaments > 0 || tiles.length === 0) {
    tiles.push(
      { id: "tournaments", ns: "playerProfile", labelKey: "tournaments", value: activity.tournaments },
      { id: "games", ns: "playerProfile", labelKey: "games", value: activity.games },
      { id: "wins", ns: "playerProfile", labelKey: "wins", value: activity.wins },
      { id: "winRate", ns: "playerProfile", labelKey: "winRate", value: formatWinRate(activity) },
    );
  }

  return tiles;
}
