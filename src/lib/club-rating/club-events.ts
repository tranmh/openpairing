/** The club area's tournaments (docs/plans/club-rating.md, "Club area"): the list, and one tournament for the club's members. */
import { db } from "@/lib/db";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import { leagueDay } from "@/lib/league/league-time";
import { inLeagueSeason, SEASON_FACT_SELECT } from "@/lib/league/season-fact";

const EVENT = {
  id: true,
  name: true,
  type: true,
  isMatch: true,
  timeControlType: true,
  status: true,
  dateFrom: true,
  dateTo: true,
  visibility: true,
  _count: { select: { players: true } },
} as const;

const day = (d: Date | null) => (d ? leagueDay(d) : null);

export async function loadClubEvents(clubId: string) {
  const rows = await db.clubTournament.findMany({
    where: { clubId, ...ON_REAL_TOURNAMENT },
    orderBy: [{ tournament: { dateFrom: "desc" } }, { createdAt: "desc" }],
    select: { countsForRating: true, tournament: { select: EVENT } },
  });
  return rows.map(({ countsForRating, tournament: { _count, dateFrom, dateTo, ...t } }) => ({
    ...t,
    from: day(dateFrom),
    to: day(dateTo),
    players: _count.players,
    countsForRating,
  }));
}
export type ClubEvent = Awaited<ReturnType<typeof loadClubEvents>>[number];

/**
 * A tournament of the club; null = not one of this club's. `held`: a league
 * division keeps lineups and results back until they are released, so its
 * members get the public pages only.
 */
export async function loadClubEvent(clubId: string, tournamentId: string) {
  const row = await db.clubTournament.findFirst({
    where: { clubId, tournamentId, ...ON_REAL_TOURNAMENT },
    select: {
      countsForRating: true,
      tournament: {
        select: {
          ...EVENT,
          ...SEASON_FACT_SELECT,
          publicSlug: true,
          createdById: true,
          leagueLineups: true,
          players: { orderBy: [{ startingRank: "asc" }, { name: "asc" }], select: { id: true, name: true, active: true } },
        },
      },
    },
  });
  if (!row) return null;
  const { _count, dateFrom, dateTo, ...t } = row.tournament;
  return {
    ...t,
    from: day(dateFrom),
    to: day(dateTo),
    countsForRating: row.countsForRating,
    held: t.leagueLineups || inLeagueSeason(t),
  };
}
