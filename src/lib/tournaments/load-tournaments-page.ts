import { runningStage } from "@/lib/main-tournament/running";
import { MAIN_TOURNAMENT, wholeStatus } from "@/lib/main-tournament/where";
import { db } from "@/lib/db";
import { isAdminTier } from "@/lib/roles";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import type { Prisma } from "@/generated/prisma/client";
import {
  TOURNAMENTS_PAGE_SIZE,
  TOURNAMENTS_PAGE_SIZE_MAX,
} from "@/lib/validations/tournament-list-query";

/**
 * Shared loader for the tournament list. Used by the dashboard page
 * (`src/app/(dashboard)/tournaments/page.tsx`) and by
 * `GET /api/tournaments` (and through it the MCP `list_tournaments` tool),
 * so the role → scope rules cannot drift between the two surfaces.
 */
export { TOURNAMENTS_PAGE_SIZE, TOURNAMENTS_PAGE_SIZE_MAX };

/**
 * `mine`: the tournaments the account runs (created, or invited as an
 * arbiter); `playing`: the ones it plays in; `all`: every tournament, admin
 * tier only.
 */
export type TournamentListScope = "mine" | "playing" | "all";

interface LoadArgs {
  role: string | undefined;
  userId: string;
  page: number;
  scope?: TournamentListScope;
  /**
   * Rows per page. Defaults to TOURNAMENTS_PAGE_SIZE (the dashboard grid);
   * clamped to 1..TOURNAMENTS_PAGE_SIZE_MAX.
   */
  pageSize?: number;
  /** Optional case-insensitive substring filter on the tournament name. */
  q?: string;
}

function clampPageSize(pageSize: number | undefined): number {
  if (pageSize === undefined || !Number.isFinite(pageSize)) {
    return TOURNAMENTS_PAGE_SIZE;
  }
  return Math.min(TOURNAMENTS_PAGE_SIZE_MAX, Math.max(1, Math.trunc(pageSize)));
}

export async function loadTournamentsPage({
  role,
  userId,
  page,
  scope,
  pageSize,
  q,
}: LoadArgs) {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.trunc(page) : 1;
  const take = clampPageSize(pageSize);

  const adminTier = isAdminTier(role ?? "");
  // Nobody else can widen their scope via the query param.
  const canSeeAll = adminTier;

  const mineWhere: Prisma.TournamentWhereInput = {
    ...MAIN_TOURNAMENT,
    OR: [
      { createdById: userId },
      { collaborators: { some: { userId } } },
    ],
  };

  // Rows linked to the account: its own registrations and those it made for
  // others (a child, a trainee). A draft has no page a player could open.
  const playingWhere: Prisma.TournamentWhereInput = {
    ...REAL_TOURNAMENT,
    ...MAIN_TOURNAMENT,
    visibility: { not: "DRAFT" },
    players: { some: { userId } },
  };

  const search = q?.trim();
  const nameWhere: Prisma.TournamentWhereInput | null = search
    ? { name: { contains: search, mode: "insensitive" } }
    : null;
  const withSearch = (
    base: Prisma.TournamentWhereInput,
  ): Prisma.TournamentWhereInput => {
    if (!nameWhere) return base;
    return { AND: [base, nameWhere] };
  };

  const [mineCount, playingCount, allCount] = await Promise.all([
    db.tournament.count({ where: withSearch(mineWhere) }),
    db.tournament.count({ where: withSearch(playingWhere) }),
    canSeeAll ? db.tournament.count({ where: withSearch(MAIN_TOURNAMENT) }) : Promise.resolve(0),
  ]);
  // No scope asked for: who only plays starts with the tournaments they play in.
  const asked = scope ?? (mineCount === 0 && playingCount > 0 ? "playing" : "mine");
  const effectiveScope: TournamentListScope = asked === "all" && !canSeeAll ? "mine" : asked;
  const where: Prisma.TournamentWhereInput = withSearch(
    effectiveScope === "all" ? MAIN_TOURNAMENT : effectiveScope === "playing" ? playingWhere : mineWhere,
  );

  const rows = await db.tournament.findMany({
    where,
    orderBy: [
      { dateFrom: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
    ],
    skip: (safePage - 1) * take,
    take,
    include: {
      stageLinks: { select: { number: true, target: { select: { id: true, publicSlug: true, status: true, _count: { select: { roundsList: { where: { status: { not: "PENDING" } } } } } } } } },
      _count: { select: { players: true } },
      createdBy: { select: { name: true } },
      collaborators: {
        where: { userId },
        select: { permission: true },
      },
      players: { where: { userId }, select: { id: true, name: true }, orderBy: { name: "asc" } },
    },
  });

  // One tournament in all its stages: its state as a whole, and the stage to open.
  const items = rows.map(({ stageLinks = [], ...row }) => ({
    ...row,
    status: wholeStatus({ status: row.status, stageLinks }),
    openStage: runningStage([
      { id: row.id, publicSlug: row.publicSlug, status: row.status, number: 1, started: row.status !== "SETUP" },
      ...stageLinks.map((l) => ({ id: l.target.id, publicSlug: l.target.publicSlug, status: l.target.status, number: l.number, started: l.target._count.roundsList > 0 })),
    ]),
  }));

  const total = { all: allCount, playing: playingCount, mine: mineCount }[effectiveScope];

  return {
    items,
    total,
    page: safePage,
    pageSize: take,
    scope: effectiveScope,
    canSeeAll,
    mineCount,
    playingCount,
    allCount: canSeeAll ? allCount : mineCount,
  };
}
