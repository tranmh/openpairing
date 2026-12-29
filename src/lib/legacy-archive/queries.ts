import { db } from "@/lib/db";
import { getPaginationState } from "@/lib/pagination/pagination-state";
import {
  archiveSkip,
  buildArchiveTournamentWhere,
  tournamentRefWhere,
  type ArchiveTournamentListQuery,
} from "./query-params";
import {
  formatLegacyPersonName,
  parseLegacyNameQuery,
  type LegacyPersonSearchRow,
} from "./legacy-search";

/**
 * Read-only data access for the public DWZ archive (portal64 mirror).
 *
 * Everything here is anonymous-readable historical data: no auth guard, but the
 * callers rate-limit. Listing is paginated (external pool); per-tournament and
 * per-player payloads are bounded by the entity itself, the same contract the
 * live tournament surfaces use.
 */

export interface ArchiveTournamentListItem {
  id: string;
  legacyId: number;
  tcode: string | null;
  name: string;
  organisationVkz: string | null;
  rounds: number | null;
  finishedOn: Date | null;
  computedOn: Date | null;
  playerCount: number;
}

export interface ArchiveTournamentList {
  tournaments: ArchiveTournamentListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasMore: boolean;
}

export async function listArchiveTournaments(
  query: ArchiveTournamentListQuery,
): Promise<ArchiveTournamentList> {
  const where = buildArchiveTournamentWhere(query);

  const [total, rows] = await Promise.all([
    db.legacyDwzTournament.count({ where }),
    db.legacyDwzTournament.findMany({
      where,
      // Newest finished first; the `finishedOn` index serves this. Undated rows
      // sort last (Prisma `nulls: "last"`), then by legacy id for determinism.
      orderBy: [{ finishedOn: { sort: "desc", nulls: "last" } }, { legacyId: "desc" }],
      skip: archiveSkip(query.page, query.pageSize),
      take: query.pageSize,
      select: {
        id: true,
        legacyId: true,
        tcode: true,
        name: true,
        organisationVkz: true,
        rounds: true,
        finishedOn: true,
        computedOn: true,
        _count: { select: { evaluations: true } },
      },
    }),
  ]);

  const state = getPaginationState(query.page, query.pageSize, total);

  return {
    tournaments: rows.map(({ _count, ...t }) => ({
      ...t,
      playerCount: _count.evaluations,
    })),
    total,
    page: state.totalPages === 0 ? query.page : state.page,
    pageSize: query.pageSize,
    totalPages: state.totalPages,
    hasMore: state.canNext,
  };
}

export interface ArchiveEvaluationRow {
  legacyId: number;
  pkz: string;
  playerName: string | null;
  dwzOld: number;
  dwzOldIndex: number;
  dwzNew: number;
  dwzNewIndex: number;
  delta: number;
  games: number;
  unratedGames: number | null;
  points: number;
  we: number | null;
  achievement: number | null;
  level: number | null;
}

export interface ArchiveGameRow {
  legacyId: number;
  round: number | null;
  board: number | null;
  whitePkz: string | null;
  whiteName: string | null;
  blackPkz: string | null;
  blackName: string | null;
  result: string;
  pointsWhite: number | null;
  pointsBlack: number | null;
  playedOn: Date | null;
}

export interface ArchiveTournamentDetail {
  tournament: {
    id: string;
    legacyId: number;
    tcode: string | null;
    name: string;
    organisationVkz: string | null;
    rounds: number | null;
    finishedOn: Date | null;
    computedOn: Date | null;
  };
  evaluations: ArchiveEvaluationRow[];
  games: ArchiveGameRow[] | null;
  gameCount: number;
}

export async function getArchiveTournament(
  idOrLegacyId: string,
  options: { includeGames?: boolean } = {},
): Promise<ArchiveTournamentDetail | null> {
  const tournament = await db.legacyDwzTournament.findUnique({
    where: tournamentRefWhere(idOrLegacyId),
    select: {
      id: true,
      legacyId: true,
      tcode: true,
      name: true,
      organisationVkz: true,
      rounds: true,
      finishedOn: true,
      computedOn: true,
    },
  });
  if (!tournament) return null;

  const [evaluations, gameCount, games] = await Promise.all([
    db.legacyDwzEvaluation.findMany({
      where: { tournamentId: tournament.id },
      select: {
        legacyId: true,
        pkz: true,
        dwzOld: true,
        dwzOldIndex: true,
        dwzNew: true,
        dwzNewIndex: true,
        games: true,
        unratedGames: true,
        points: true,
        we: true,
        achievement: true,
        level: true,
      },
    }),
    db.legacyDwzGame.count({ where: { tournamentId: tournament.id } }),
    options.includeGames
      ? db.legacyDwzGame.findMany({
          where: { tournamentId: tournament.id },
          orderBy: [{ round: "asc" }, { board: "asc" }],
          select: {
            legacyId: true,
            round: true,
            board: true,
            whitePkz: true,
            blackPkz: true,
            result: true,
            pointsWhite: true,
            pointsBlack: true,
            playedOn: true,
          },
        })
      : Promise.resolve(null),
  ]);

  // `pkz` is a plain column, not a relation (the archive mirrors two separate
  // legacy databases), so names come from one batched lookup.
  const pkzList = new Set<string>();
  for (const e of evaluations) pkzList.add(e.pkz);
  for (const g of games ?? []) {
    if (g.whitePkz) pkzList.add(g.whitePkz);
    if (g.blackPkz) pkzList.add(g.blackPkz);
  }
  const names = await legacyNamesByPkz([...pkzList]);

  return {
    tournament,
    evaluations: evaluations
      .map((e) => ({
        ...e,
        playerName: names.get(e.pkz) ?? null,
        delta: e.dwzNew - e.dwzOld,
      }))
      // No stored rank in the legacy evaluation table — order like a final
      // standings list (points, then new rating) with a stable name tiebreak.
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.dwzNew - a.dwzNew ||
          (a.playerName ?? a.pkz).localeCompare(b.playerName ?? b.pkz, "de"),
      ),
    games:
      games?.map((g) => ({
        ...g,
        whiteName: g.whitePkz ? names.get(g.whitePkz) ?? null : null,
        blackName: g.blackPkz ? names.get(g.blackPkz) ?? null : null,
      })) ?? null,
    gameCount,
  };
}

export interface ArchivePlayerProfile {
  person: {
    pkz: string;
    name: string;
    vorname: string | null;
    displayName: string;
    birthYear: number | null;
    sex: string | null;
    title: string | null;
    nation: string | null;
    fideId: string | null;
  };
  evaluations: {
    legacyId: number;
    dwzOld: number;
    dwzOldIndex: number;
    dwzNew: number;
    dwzNewIndex: number;
    delta: number;
    games: number;
    points: number;
    observedAt: Date | null;
    tournament: { id: string; legacyId: number; name: string; finishedOn: Date | null };
  }[];
  memberships: {
    legacyId: number;
    clubVkz: string;
    clubName: string | null;
    clubSlug: string | null;
    spielernummer: string | null;
    von: Date | null;
    bis: Date | null;
  }[];
  gameCount: number;
}

export async function getArchivePlayer(
  pkz: string,
): Promise<ArchivePlayerProfile | null> {
  const person = await db.legacyPerson.findUnique({
    where: { pkz },
    select: {
      pkz: true,
      name: true,
      vorname: true,
      birthYear: true,
      sex: true,
      title: true,
      nation: true,
      fideId: true,
    },
  });
  if (!person) return null;

  const [evaluations, memberships, gameCount] = await Promise.all([
    db.legacyDwzEvaluation.findMany({
      where: { pkz },
      orderBy: [{ observedAt: "asc" }, { legacyId: "asc" }],
      select: {
        legacyId: true,
        dwzOld: true,
        dwzOldIndex: true,
        dwzNew: true,
        dwzNewIndex: true,
        games: true,
        points: true,
        observedAt: true,
        tournament: {
          select: { id: true, legacyId: true, name: true, finishedOn: true },
        },
      },
    }),
    db.legacyMembership.findMany({
      where: { pkz },
      orderBy: [{ von: "asc" }, { legacyId: "asc" }],
      select: {
        legacyId: true,
        clubVkz: true,
        spielernummer: true,
        von: true,
        bis: true,
      },
    }),
    db.legacyDwzGame.count({
      where: { OR: [{ whitePkz: pkz }, { blackPkz: pkz }] },
    }),
  ]);

  // Best-effort join onto today's club directory: the DSB VKZ is the Club
  // `clubKey`. Unknown codes stay unresolved rather than failing the page.
  const vkzList = [...new Set(memberships.map((m) => m.clubVkz))];
  const clubs =
    vkzList.length > 0
      ? await db.club.findMany({
          where: { clubKey: { in: vkzList } },
          select: { clubKey: true, name: true, slug: true },
        })
      : [];
  const clubByKey = new Map(clubs.map((c) => [c.clubKey, c]));

  return {
    person: { ...person, displayName: formatLegacyPersonName(person) },
    evaluations: evaluations.map((e) => ({ ...e, delta: e.dwzNew - e.dwzOld })),
    memberships: memberships.map((m) => ({
      ...m,
      clubName: clubByKey.get(m.clubVkz)?.name ?? null,
      clubSlug: clubByKey.get(m.clubVkz)?.slug ?? null,
    })),
    gameCount,
  };
}

/** Does an archive-only person exist for this pkz? Used by the live player
 *  profile page to redirect instead of 404-ing. */
export async function legacyPersonExists(pkz: string): Promise<boolean> {
  const hit = await db.legacyPerson.findUnique({
    where: { pkz },
    select: { pkz: true },
  });
  return hit !== null;
}

/**
 * Name/pkz lookup over `LegacyPerson` for the public player search fallback.
 * Only called when the current rating lists returned a short page, so the extra
 * query is off the hot path. Returns at most `limit` rows.
 */
export async function findLegacyPersons({
  q,
  limit,
}: {
  q: string;
  limit: number;
}): Promise<LegacyPersonSearchRow[]> {
  const parsed = parseLegacyNameQuery(q);
  if (!parsed || limit <= 0) return [];

  const nameFilter = parsed.contains
    ? { contains: parsed.surname, mode: "insensitive" as const }
    : { startsWith: parsed.surname, mode: "insensitive" as const };

  const nameClause: Record<string, unknown> = { name: nameFilter };
  if (parsed.firstName) {
    nameClause.vorname = {
      startsWith: parsed.firstName,
      mode: "insensitive" as const,
    };
  }

  return db.legacyPerson.findMany({
    where: { OR: [nameClause, { pkz: q.trim() }] },
    orderBy: [{ name: "asc" }, { vorname: "asc" }],
    take: limit,
    select: {
      pkz: true,
      name: true,
      vorname: true,
      title: true,
      fideId: true,
      birthYear: true,
      nation: true,
      sex: true,
    },
  });
}

async function legacyNamesByPkz(
  pkzList: string[],
): Promise<Map<string, string>> {
  if (pkzList.length === 0) return new Map();
  const people = await db.legacyPerson.findMany({
    where: { pkz: { in: pkzList } },
    select: { pkz: true, name: true, vorname: true },
  });
  return new Map(people.map((p) => [p.pkz, formatLegacyPersonName(p)]));
}
