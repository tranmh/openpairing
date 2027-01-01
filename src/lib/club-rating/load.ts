/**
 * Reads a club's rating data and computes its tables (docs/plans/club-rating.md).
 * Computed on every read from the stored games: nothing to invalidate when a
 * result is corrected, a round reopened or a setting changed.
 */
import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { db } from "@/lib/db";
import { DWZ_RATED_ROUNDS } from "@/lib/dwz/rated-games";
import { leagueDay } from "@/lib/league/league-time";
import { ON_REAL_TOURNAMENT, REAL_TOURNAMENT } from "@/lib/test-copy";
import { computeClubRatings, type RatedGame, type RatedResult } from "./elo";
import { matchMembers } from "./match-members";
import { CLUB_RATING_DEFAULTS, type ClubRatingConfig } from "./settings";
import { tournamentGames } from "./tournament-games";

const IDENTITY = { id: true, name: true, userId: true, fideId: true, nationalId: true } as const;

export async function loadClubRatingConfig(clubId: string): Promise<ClubRatingConfig> {
  const row = await db.clubRatingSettings.findUnique({ where: { clubId }, omit: { clubId: true, updatedAt: true } });
  return row ?? CLUB_RATING_DEFAULTS;
}

/** The counting games of the club: confirmed member games and the games of its counting tournaments. */
export async function loadRatedGames(clubId: string, members: Parameters<typeof matchMembers>[1]): Promise<RatedGame[]> {
  const [own, tournaments] = await Promise.all([
    db.clubGame.findMany({
      where: { clubId, status: "CONFIRMED" },
      select: { id: true, mode: true, result: true, playedAt: true, createdAt: true, whiteMemberId: true, blackMemberId: true },
    }),
    db.clubTournament.findMany({
      where: { clubId, countsForRating: true, ...ON_REAL_TOURNAMENT },
      select: {
        players: { select: { playerId: true, memberId: true } },
        tournament: {
          select: {
            id: true,
            name: true,
            timeControlType: true,
            dateFrom: true,
            dateTo: true,
            roundSchedules: { select: { roundNumber: true, dateTime: true } },
            players: { select: IDENTITY },
            roundsList: { ...DWZ_RATED_ROUNDS, select: { ...DWZ_RATED_ROUNDS.select, createdAt: true } },
          },
        },
      },
    }),
  ]);
  return [
    ...own.map((g) => ({
      id: g.id,
      mode: g.mode,
      whiteId: g.whiteMemberId,
      blackId: g.blackMemberId,
      result: g.result as RatedResult,
      day: g.playedAt.toISOString().slice(0, 10),
      at: g.createdAt.getTime(),
      seq: 0,
      event: null,
    })),
    ...tournaments.flatMap(({ tournament, players }) =>
      tournamentGames(tournament, matchMembers(tournament.players, members, new Map(players.map((p) => [p.playerId, p.memberId])))),
    ),
  ];
}

/** The club's members and rating tables. Former members keep their history but are marked inactive. */
export async function loadClubRatings(clubId: string) {
  const [config, members] = await Promise.all([
    loadClubRatingConfig(clubId),
    db.clubMember.findMany({ where: { clubId }, orderBy: { name: "asc" }, select: { ...IDENTITY, active: true } }),
  ]);
  const games = await loadRatedGames(clubId, members);
  return { config, members, ratings: computeClubRatings(config, members.map((m) => m.id), games) };
}

/** Member games newest first; the open ones (pending, disputed) always, the settled ones by page. */
export async function loadClubGames(clubId: string, page: { skip: number; take: number }) {
  const select = {
    id: true,
    mode: true,
    result: true,
    playedAt: true,
    status: true,
    confirmation: true,
    createdByMemberId: true,
    decidedById: true,
    disputeReason: true,
    revision: true,
    whiteMember: { select: { id: true, name: true, userId: true } },
    blackMember: { select: { id: true, name: true, userId: true } },
  } as const;
  const orderBy = [{ playedAt: "desc" as const }, { createdAt: "desc" as const }];
  const [open, settled, total] = await Promise.all([
    db.clubGame.findMany({ where: { clubId, status: { in: ["PENDING", "DISPUTED"] } }, orderBy, select }),
    db.clubGame.findMany({ where: { clubId, status: { in: ["CONFIRMED", "REJECTED"] } }, orderBy, select, ...page }),
    db.clubGame.count({ where: { clubId, status: { in: ["CONFIRMED", "REJECTED"] } } }),
  ]);
  return { open, settled, total };
}
export type ClubGameRow = Awaited<ReturnType<typeof loadClubGames>>["open"][number];

/** The facts `allowedActions` reads from a loaded game. */
export function gameFactsOf(game: Omit<ClubGameRow, "mode" | "result" | "playedAt" | "disputeReason" | "revision">) {
  const opponent = game.createdByMemberId === game.whiteMember.id ? game.blackMember : game.whiteMember;
  return {
    status: game.status,
    confirmation: game.confirmation,
    whiteMemberId: game.whiteMember.id,
    blackMemberId: game.blackMember.id,
    createdByMemberId: game.createdByMemberId,
    decidedByAdmin: game.decidedById !== null,
    opponentHasAccount: opponent.userId !== null,
  };
}

/** The club's tournaments with how every player is matched to a member, for the admins. */
export async function loadClubTournaments(clubId: string, members: Parameters<typeof matchMembers>[1]) {
  const rows = await db.clubTournament.findMany({
    where: { clubId },
    orderBy: [{ tournament: { dateFrom: "desc" } }, { createdAt: "desc" }],
    select: {
      countsForRating: true,
      players: { select: { playerId: true, memberId: true } },
      tournament: {
        select: { id: true, name: true, timeControlType: true, dateFrom: true, isTestCopy: true, players: { orderBy: { name: "asc" }, select: IDENTITY } },
      },
    },
  });
  return rows.map(({ tournament, players, countsForRating }) => {
    const assigned = new Map(players.map((p) => [p.playerId, p.memberId]));
    const matched = matchMembers(tournament.players, members, assigned);
    return {
      id: tournament.id,
      name: tournament.name,
      mode: tournament.timeControlType,
      day: tournament.dateFrom ? leagueDay(tournament.dateFrom) : null,
      countsForRating,
      players: tournament.players.map((p) => ({
        id: p.id,
        name: p.name,
        fideId: p.fideId,
        nationalId: p.nationalId,
        memberId: matched.get(p.id) ?? null,
        manual: assigned.has(p.id),
      })),
    };
  });
}

/** The clubs whose rating the user is part of: as a member, or as a club admin. */
export function loadMyClubs(userId: string) {
  return db.leagueClub.findMany({
    where: { OR: [{ members: { some: { userId, active: true } } }, { officials: { some: { userId, role: "CLUB_ADMIN" } } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/** The user's own tournaments that belong to no club yet. */
export function loadAddableTournaments(userId: string) {
  return db.tournament.findMany({
    where: { ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT, clubTournament: null, OR: [{ createdById: userId }, { collaborators: { some: { userId } } }] },
    orderBy: [{ dateFrom: "desc" }, { createdAt: "desc" }],
    select: { id: true, name: true },
  });
}
