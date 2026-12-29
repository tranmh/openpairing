import { db } from "@/lib/db";
import { isAdminTier } from "@/lib/roles";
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

export type TournamentListScope = "mine" | "all";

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
  // ARBITER may browse every tournament read-only; the admin tier already
  // sees everything. PLAYER/VIEWER can never widen their scope via the
  // query param.
  const canSeeAll = adminTier || role === "ARBITER";

  const mineWhere: Prisma.TournamentWhereInput = {
    OR: [
      { createdById: userId },
      { collaborators: { some: { userId } } },
    ],
  };

  const search = q?.trim();
  const nameWhere: Prisma.TournamentWhereInput | null = search
    ? { name: { contains: search, mode: "insensitive" } }
    : null;
  const withSearch = (
    base: Prisma.TournamentWhereInput,
  ): Prisma.TournamentWhereInput => {
    if (!nameWhere) return base;
    return Object.keys(base).length === 0 ? nameWhere : { AND: [base, nameWhere] };
  };

  const effectiveScope: TournamentListScope = canSeeAll
    ? (scope ?? (adminTier ? "all" : "mine"))
    : "mine";
  const where: Prisma.TournamentWhereInput = withSearch(
    effectiveScope === "all" ? {} : mineWhere,
  );

  const [items, mineCount, allCount] = await Promise.all([
    db.tournament.findMany({
      where,
      orderBy: [
        { dateFrom: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
      ],
      skip: (safePage - 1) * take,
      take,
      include: {
        _count: { select: { players: true } },
        createdBy: { select: { name: true } },
        collaborators: {
          where: { userId },
          select: { permission: true },
        },
      },
    }),
    db.tournament.count({ where: withSearch(mineWhere) }),
    canSeeAll ? db.tournament.count({ where: withSearch({}) }) : Promise.resolve(0),
  ]);

  const total = effectiveScope === "all" ? allCount : mineCount;

  return {
    items,
    total,
    page: safePage,
    pageSize: take,
    scope: effectiveScope,
    canSeeAll,
    mineCount,
    allCount: canSeeAll ? allCount : mineCount,
  };
}
