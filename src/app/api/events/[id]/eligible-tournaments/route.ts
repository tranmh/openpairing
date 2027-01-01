import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireEventAccess, isAdminTier } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { REAL_TOURNAMENT } from "@/lib/test-copy";

type Params = { id: string };

/**
 * Tournaments the current user (or admin tier) can attach to this event:
 * - owned by the current user (or all if ADMIN/SUPER_ADMIN)
 * - currently standalone (eventId = null) OR in a different event
 */
export const GET = route<Params>(
  "GET /api/events/[id]/eligible-tournaments",
  { ns: "apiError" },
  async (_request, { id }) => {
    const { session } = authed(await requireEventAccess(id));
    const role = (session.user as { role?: string }).role ?? "";
    const userId = session.user.id;

    // Never a test copy (docs/plans/arbiter-flexibility.md, Phase 6): it
    // cannot be attached (TEST_COPY_NOT_PUBLIC).
    const where =
      isAdminTier(role)
        ? { OR: [{ eventId: null }, { eventId: { not: id } }], ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT }
        : {
            createdById: userId,
            OR: [{ eventId: null }, { eventId: { not: id } }],
            ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT,
          };

    const items = await db.tournament.findMany({
      where,
      orderBy: { name: "asc" },
      select: { id: true, name: true, eventId: true },
      take: 200,
    });

    return NextResponse.json(items);
  },
);
