import type { BadgeType } from "@/generated/prisma/client";
import type { AggregatedTournament } from "@/lib/profile/aggregate";
import { BADGE_CATALOG } from "./catalog";

export interface DetectedBadge {
  type: BadgeType;
  /** `{ tournamentId }` for a per-tournament badge, `{}` for a cumulative one. */
  payload: Record<string, unknown>;
}

const threshold = (type: BadgeType): number => BADGE_CATALOG[type].threshold!;

/**
 * A tournament entry that can earn a per-tournament badge: the tournament
 * is finished, the player did not withdraw (nor did their team), and the row is not a moved-out
 * row (the person moved to another tournament of the event after the start:
 * a partial tournament).
 */
function finished(t: AggregatedTournament): boolean {
  return t.completed && !t.withdrawn && !t.movedOut;
}

/**
 * A tournament that counts toward the cumulative badges: finished, at least
 * one game over the board, not a moved-out row (its person counts in the
 * tournament they moved to).
 */
function counted(t: AggregatedTournament): boolean {
  return t.completed && t.totalGames >= 1 && !t.movedOut;
}

/**
 * Pure detector — runs over an aggregated cross-tournament view of a profile
 * and returns the badges it has earned (docs/plans/player-journey-bundle.md,
 * D2). The writer (src/lib/badges/award.ts) persists them under the
 * (profileId, type, payload) unique key. Per-tournament badges need a
 * finished tournament the player neither withdrew from nor moved out of.
 *
 * - PERFECT_SCORE: the tournament won game by game — at least
 *   MIN_GAMES_PER_TOURNAMENT_BADGE (5) games over the board, every one won,
 *   and every COMPLETED round of the tournament played over the board (a
 *   bye, an absence, a forfeit either way disqualifies).
 * - NO_FORFEITS: at least MIN_GAMES_PER_TOURNAMENT_BADGE (5) games over the
 *   board and no forfeited game (no loss by forfeit, no double forfeit, no
 *   forfeit scored as a draw; a forfeit win — the opponent did not show —
 *   does not count against it).
 * - IRON_PLAYER_10 / 25 / 50: that many finished tournaments with at least
 *   one game over the board (moved-out rows not counted); the highest tier
 *   reached.
 * - CENTURION: 100 games over the board in finished tournaments (a
 *   moved-out row's games included).
 */
export function detectBadges(tournaments: AggregatedTournament[]): DetectedBadge[] {
  const out: DetectedBadge[] = [];

  for (const t of tournaments) {
    if (!finished(t) || t.totalGames === 0) continue;
    const payload = { tournamentId: t.tournamentId };
    if (
      t.forfeited === 0 &&
      t.totalGames >= threshold("PERFECT_SCORE") &&
      t.wins === t.totalGames &&
      t.roundsHeld > 0 &&
      t.roundsPlayed === t.roundsHeld
    ) {
      out.push({ type: "PERFECT_SCORE", payload });
    }
    if (t.forfeited === 0 && t.totalGames >= threshold("NO_FORFEITS")) {
      out.push({ type: "NO_FORFEITS", payload });
    }
  }

  // Cumulative badges — finished tournaments with a game (countTournamentEntries'
  // moved-out rule included; inline: this module stays free of the db import).
  const totalTournaments = tournaments.filter(counted).length;
  const iron = (["IRON_PLAYER_50", "IRON_PLAYER_25", "IRON_PLAYER_10"] as const).find(
    (type) => totalTournaments >= threshold(type),
  );
  if (iron) out.push({ type: iron, payload: {} });

  const totalGames = tournaments.filter((t) => t.completed).reduce((s, t) => s + t.totalGames, 0);
  if (totalGames >= threshold("CENTURION")) out.push({ type: "CENTURION", payload: {} });

  return out;
}
