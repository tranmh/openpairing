/**
 * The public arbiter profile's headline figures — shared by the page
 * (`/public/arbiters/[slugOrId]`) and its JSON twin
 * (`GET /api/public/arbiters/[slugOrId]/stats`).
 *
 * `totalPlayers` counts Player rows across the arbiter's tournaments minus
 * moved-out rows (src/lib/event/moved-out.ts): a player moved from A to B of
 * one event after the start has two rows and counts once when the arbiter
 * runs both.
 */
import { MOVED_OUT_PLAYER_SELECT, countWithoutMovedOut, toEventPlayerRow, type EventPlayerRow } from "@/lib/event/moved-out";

/** The player columns `buildArbiterStats` reads. */
export const ARBITER_STATS_PLAYER_SELECT = { ...MOVED_OUT_PLAYER_SELECT, federation: true } as const;

export interface ArbiterStatsInput {
  tournaments: readonly { federation: string | null; dateFrom: Date | null; organizer: string | null }[];
  players: readonly (Omit<EventPlayerRow, "eventId"> & {
    federation: string | null;
    tournament: { eventId: string | null };
  })[];
  /** Individual + team games. */
  totalGames: number;
}

export interface ArbiterStats {
  tournamentsHosted: number;
  totalPlayers: number;
  totalGames: number;
  federationsCovered: number;
  yearsActive: number;
  earliestYear: number | null;
  organisers: { name: string; count: number }[];
}

export function buildArbiterStats({ tournaments, players, totalGames }: ArbiterStatsInput): ArbiterStats {
  const federations = new Set<string>();
  for (const t of tournaments) if (t.federation) federations.add(t.federation);
  for (const p of players) if (p.federation) federations.add(p.federation);

  const years = new Set<number>();
  for (const t of tournaments) if (t.dateFrom) years.add(t.dateFrom.getFullYear());

  const organisers = new Map<string, number>();
  for (const t of tournaments) {
    if (t.organizer && t.organizer.trim()) {
      organisers.set(t.organizer, (organisers.get(t.organizer) ?? 0) + 1);
    }
  }
  const topOrganisers = [...organisers.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    tournamentsHosted: tournaments.length,
    totalPlayers: countWithoutMovedOut(players.map(toEventPlayerRow)),
    totalGames,
    federationsCovered: federations.size,
    yearsActive: years.size,
    earliestYear: years.size > 0 ? Math.min(...years) : null,
    organisers: topOrganisers,
  };
}
