/**
 * The reads of league clubs (docs/plans/team-leagues.md, Phase 2): the club
 * list (paginated, searchable: the club pool grows with every season and
 * organizer), one club with its venues and teams, and the club teams of a
 * season (the club-number rule).
 *
 * Contact data (`contactName`, `contactEmail`, `contactPhone`) is personal
 * data: it goes to the club's creator, the admin tier and the club's own
 * admins (`ClubOfficial`, Phase 5) only (`clubContactViewer`,
 * `checkOwnership`). Every other user sees the club's name, short name,
 * code, website and venues, with `contactsHidden: true`. Fielding a team of
 * the club grants nothing: any organizer can link any club to a team of his
 * own (review finding 3 of Phase 2b), and a captain of one of its teams is no
 * club admin.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { checkOwnership } from "@/lib/auth-helpers";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import type { SeasonClubTeam } from "./clubs";

export const CLUB_PAGE_SIZE = 50;

const CLUB_LIST_SELECT = {
  id: true,
  name: true,
  shortName: true,
  zps: true,
  contactName: true,
  createdById: true,
  _count: { select: { venues: true, teams: true } },
} as const satisfies Prisma.LeagueClubSelect;

export interface ClubViewer {
  id: string;
  role: string;
  /** The clubs the viewer is an admin (`ClubOfficial`) of (Phase 5); absent = none (`loadOfficialClubIds`). */
  officialClubIds?: ReadonlySet<string>;
}

/** The clubs a user is a club admin of (one read). */
export async function loadOfficialClubIds(userId: string): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db.clubOfficial.findMany({ where: { userId, role: "CLUB_ADMIN" }, select: { clubId: true } });
  return new Set(rows.map((r) => r.clubId));
}

/** The club's contact fields. */
export const CLUB_CONTACT_FIELDS = ["contactName", "contactEmail", "contactPhone"] as const;

/**
 * Which of `clubs` the viewer may see the contact data of: its creator, the
 * admin tier (`checkOwnership`) and the club's own admins
 * (`viewer.officialClubIds`). No query.
 */
export function clubContactViewer(viewer: ClubViewer, clubs: readonly { id: string; createdById: string }[]): Set<string> {
  return new Set(
    clubs.filter((c) => checkOwnership(viewer.role, viewer.id, c.createdById) || viewer.officialClubIds?.has(c.id) === true).map((c) => c.id),
  );
}

/** The club without its contact data (another organizer's club). */
function hideContacts<T extends Record<string, unknown>>(club: T): T & { contactsHidden: true } {
  const out: Record<string, unknown> = { ...club, contactsHidden: true };
  for (const f of CLUB_CONTACT_FIELDS) if (f in out) out[f] = null;
  return out as T & { contactsHidden: true };
}

export async function listLeagueClubs(query: { q?: string; page?: number; pageSize?: number }, viewer: ClubViewer) {
  const pageSize = query.pageSize ?? CLUB_PAGE_SIZE;
  const page = query.page ?? 1;
  const q = query.q?.trim();
  const where: Prisma.LeagueClubWhereInput = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { shortName: { contains: q, mode: "insensitive" } },
          { zps: { equals: q.toUpperCase() } },
        ],
      }
    : {};
  const [total, rows] = await Promise.all([
    db.leagueClub.count({ where }),
    db.leagueClub.findMany({
      where,
      select: CLUB_LIST_SELECT,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  const contacts = clubContactViewer(viewer, rows);
  return {
    total,
    page,
    pageSize,
    clubs: rows.map(({ _count, ...c }) => {
      const row = { ...c, venueCount: _count.venues, teamCount: _count.teams };
      return contacts.has(c.id) ? { ...row, contactsHidden: false as const } : hideContacts(row);
    }),
  };
}

/**
 * One club, its venues by number and the teams it fields (newest season
 * first); its contact data only for a viewer `clubContactViewer` admits.
 */
export async function loadLeagueClub(id: string, viewer: ClubViewer) {
  const club = await loadLeagueClubRow(id);
  if (!club) return null;
  const contacts = clubContactViewer(viewer, [club]);
  return contacts.has(club.id) ? { ...club, contactsHidden: false as const } : hideContacts(club);
}

function loadLeagueClubRow(id: string) {
  return db.leagueClub.findUnique({
    where: { id },
    include: {
      venues: { orderBy: { number: "asc" } },
      teams: {
        select: {
          id: true,
          name: true,
          clubTeamNumber: true,
          // Final review B3: what the club's admins may manage (the club admin page lists only these).
          clubAdminsDelegated: true,
          tournament: {
            select: { id: true, name: true, event: { select: { id: true, name: true, seasonLabel: true, nextSeason: { select: { id: true } } } } },
          },
        },
        orderBy: [{ tournament: { createdAt: "desc" } }, { clubTeamNumber: "asc" }],
        take: 200,
      },
    },
  });
}

type TeamClient = Pick<Prisma.TransactionClient, "tournament" | "team">;

/**
 * The teams with a club in the season of `tournamentId`: every team tournament
 * of its event, or the tournament alone when it has no event. A club's team
 * numbers are unique across them ("Club II" is one team per season).
 */
export async function loadSeasonClubTeams(client: TeamClient, tournamentId: string): Promise<SeasonClubTeam[]> {
  const t = await client.tournament.findUnique({ where: { id: tournamentId }, select: { eventId: true, isTestCopy: true } });
  if (!t) return [];
  // A test copy is in no season (REAL_TOURNAMENT): only its own teams count.
  const tournamentIds = t.eventId && !t.isTestCopy
    ? (
        await client.tournament.findMany({
          where: { eventId: t.eventId, isTestCopy: false },
          select: { id: true, type: true },
        })
      )
        .filter((x) => isLeagueDivisionType(x.type))
        .map((x) => x.id)
    : [tournamentId];
  if (!tournamentIds.includes(tournamentId)) tournamentIds.push(tournamentId);
  const teams = await client.team.findMany({
    where: { tournamentId: { in: tournamentIds }, leagueClubId: { not: null } },
    select: { id: true, tournamentId: true, leagueClubId: true, clubTeamNumber: true },
  });
  return teams.map((team) => ({
    teamId: team.id,
    tournamentId: team.tournamentId,
    leagueClubId: team.leagueClubId,
    clubTeamNumber: team.clubTeamNumber,
  }));
}
