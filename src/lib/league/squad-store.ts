/**
 * The reads of the squad lists (docs/plans/team-leagues.md, Phase 4): a
 * season's entries, a team's squad as its division sees it (the live
 * `SquadEntry` rows on the server, the read-only snapshot on the offline
 * binary), the season's squad deadlines, and the appearance counts per entry.
 *
 * Which source a team reads (`loadTeamSquad`): the live list when the team
 * has a club and its division a league season in this database (the
 * hosted server); otherwise the snapshot `Team.squadSnapshot` the division
 * was checked out with (the offline binary keeps no season or club rows:
 * `Team.leagueClubId` is server-kept, empty there). A test copy is in no
 * season (`REAL_TOURNAMENT`): it reads the snapshot its teams were copied
 * with, if any.
 */
import type { Prisma, SquadEntry } from "@/generated/prisma/client";
import { isLeagueSeason } from "./season";
import { readSquadSnapshot, snapshotEntryOf, type SquadListEntry } from "./lineup-entries";

type Client = Pick<Prisma.TransactionClient, "squadEntry" | "event" | "tournament" | "team">;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** A `SquadEntry` row as the squad lists and the lineup dialog read it. */
export function squadListEntryOf(row: SquadEntry): SquadListEntry {
  return {
    id: row.id,
    rank: row.rank,
    name: row.name,
    teamNumber: row.teamNumber,
    reserveTeamNumber: row.reserveTeamNumber,
    reserveRank: row.reserveRank,
    isGuest: row.isGuest,
    status: row.status,
    validFrom: iso(row.validFrom),
    validUntil: iso(row.validUntil),
    ratingNational: row.ratingNational,
    ratingInternational: row.ratingInternational,
    title: row.title,
    fideId: row.fideId,
    nationalId: row.nationalId,
    pkz: row.pkz,
    dwzIndex: row.dwzIndex,
    birthDate: iso(row.birthDate),
    federation: row.federation,
    sex: row.sex,
    email: row.email,
  };
}

/** The season's squad values; null when the event is not a league season. */
export async function loadSeasonSquadSettings(client: Pick<Client, "event">, eventId: string) {
  const e = await client.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      kind: true,
      squadDeadline: true,
      participationDeadline: true,
    },
  });
  if (!e || !isLeagueSeason(e)) return null;
  return e;
}

export type SeasonSquadSettings = NonNullable<Awaited<ReturnType<typeof loadSeasonSquadSettings>>>;

/** A season's squad entries (one club, or every club), by club and rank. */
export async function loadSeasonSquads(client: Pick<Client, "squadEntry">, eventId: string, leagueClubId?: string) {
  return client.squadEntry.findMany({
    where: { eventId, ...(leagueClubId ? { leagueClubId } : {}) },
    orderBy: [{ leagueClubId: "asc" }, { rank: "asc" }, { createdAt: "asc" }],
  });
}

export interface TeamSquad {
  /** live: the season's rows; snapshot: the carried copy; none: no squad list (a team without a club). */
  source: "live" | "snapshot" | "none";
  entries: SquadListEntry[];
}

export interface SquadDivision {
  id: string;
  eventId: string | null;
  isTestCopy: boolean;
}

export interface SquadTeam {
  id: string;
  leagueClubId: string | null;
  squadSnapshot: unknown;
}

/** The season a division reads its squads live from, or null (offline binary, test copy, no season). */
export async function liveSeasonOf(client: Pick<Client, "event">, division: SquadDivision): Promise<SeasonSquadSettings | null> {
  if (!division.eventId || division.isTestCopy) return null;
  return loadSeasonSquadSettings(client, division.eventId);
}

/** A team's squad as its division sees it (see the file comment). */
export async function loadTeamSquad(
  client: Client,
  division: SquadDivision,
  team: SquadTeam,
  season?: SeasonSquadSettings | null,
): Promise<TeamSquad> {
  const live = season === undefined ? await liveSeasonOf(client, division) : season;
  if (live && team.leagueClubId) {
    const rows = await loadSeasonSquads(client, live.id, team.leagueClubId);
    return { source: "live", entries: rows.map(squadListEntryOf) };
  }
  const snapshot = readSquadSnapshot(team.squadSnapshot);
  if (snapshot) return { source: "snapshot", entries: snapshot.entries };
  return { source: "none", entries: [] };
}

/** The squad snapshot of a team, as the checkout writes it (`Team.squadSnapshot`). */
export function buildSquadSnapshot(entries: readonly SquadListEntry[], now: Date) {
  return { version: 1 as const, takenAt: now.toISOString(), entries: entries.map(snapshotEntryOf) };
}

/**
 * Refresh the squad snapshots of a division's club teams from the live
 * squad lists (the offline checkout calls it before it builds the payload;
 * the division then carries what the binary validates against). A team
 * without a club, or a division outside a league season, keeps its value.
 * Returns the number of teams written.
 */
export async function refreshSquadSnapshots(
  client: Client,
  tournamentId: string,
  now = new Date(),
  /**
   * The division whose live season the squads come from, when it is not
   * `tournamentId` itself: a test copy (review finding m7) is in no season and
   * takes the original's squads as its snapshot.
   */
  seasonFrom?: string,
): Promise<number> {
  const t = await client.tournament.findUnique({ where: { id: seasonFrom ?? tournamentId }, select: { id: true, eventId: true, isTestCopy: true, leagueLineups: true } });
  if (!t || !t.leagueLineups) return 0;
  const season = await liveSeasonOf(client, t);
  if (!season) return 0;
  const teams = await client.team.findMany({ where: { tournamentId, leagueClubId: { not: null } }, select: { id: true, leagueClubId: true } });
  if (teams.length === 0) return 0;
  const rows = await loadSeasonSquads(client, season.id);
  const byClub = new Map<string, SquadListEntry[]>();
  for (const r of rows) {
    const list = byClub.get(r.leagueClubId) ?? [];
    list.push(squadListEntryOf(r));
    byClub.set(r.leagueClubId, list);
  }
  for (const team of teams) {
    const snapshot = buildSquadSnapshot(byClub.get(team.leagueClubId!) ?? [], now);
    await client.team.update({ where: { id: team.id }, data: { squadSnapshot: snapshot as unknown as Prisma.InputJsonValue } });
  }
  return teams.length;
}
