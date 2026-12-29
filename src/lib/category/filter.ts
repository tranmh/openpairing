import {
  playerMatchesCategory,
  type CategoryDef,
  type PlayerCategoryInfo,
} from "./predicate";

/**
 * Keep the rows whose player matches `category` and re-rank them 1..n in
 * their order. Rows that share a rank keep sharing one (standard competition
 * ranking: 1, 2, 2, 4): a knockout's bracket ranks — the losing
 * semi-finalists share third place — and a full tie of a score table survive
 * the filter (follow-up F-B6).
 *
 * Generic over the row shape: it reads only `playerId` and replaces `rank`, so
 * both `StandingsRow` and the kiosk's slimmer snapshot row can be filtered.
 * Rows whose player is missing from `players` are dropped.
 */
export function filterStandingsByCategory<T extends { playerId: string; rank: number }>(
  rows: T[],
  category: CategoryDef,
  players: Map<string, PlayerCategoryInfo>,
): T[] {
  const filtered = rows.filter((row) => {
    const player = players.get(row.playerId);
    if (!player) return false;
    return playerMatchesCategory(player, category);
  });

  // Re-assign ranks within the filtered list; a row tied with the row
  // before it (same source rank) takes that row's new rank.
  const out: T[] = [];
  filtered.forEach((row, i) => {
    const previous = i > 0 ? filtered[i - 1] : null;
    const rank = previous && previous.rank === row.rank ? out[i - 1].rank : i + 1;
    out.push({ ...row, rank });
  });
  return out;
}
