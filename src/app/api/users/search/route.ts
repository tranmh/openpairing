import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { emailEquals } from "@/lib/email/address";
import { authed, route } from "@/lib/api/route";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const MAX_SCAN = 400;

/**
 * The accounts a tournament director may add as arbiters. Every account can
 * be one (docs/plans/one-account.md), so the search must not turn into a
 * directory of all players and their addresses: by name it finds only those
 * who already run or officiate a tournament (as before, the arbiters);
 * anyone else by their complete e-mail address.
 */

export const GET = route(
  "GET /api/users/search",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const { user } = authed(await requireAuth());
    if (!canManageTournaments(user.role)) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";

    if (q.length < 2) {
      return NextResponse.json({ entries: [], total: 0 });
    }

    const rawLimit = parseInt(searchParams.get("limit") ?? "", 10);
    const limit = Math.min(
      Math.max(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT, 1),
      MAX_LIMIT,
    );
    const rawOffset = parseInt(searchParams.get("offset") ?? "", 10);
    const offset = Math.min(
      Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0),
      Math.max(MAX_SCAN - limit, 0),
    );

    // Caller is always excluded; callers (e.g. the collaborator picker)
    // can pass `excludeIds=u2,u3` to also drop already-added users so the
    // pager `total` matches what the user can actually pick.
    const extraExcludes = (searchParams.get("excludeIds") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id !== user.id);

    const where: Record<string, unknown> = {
      role: { not: "SUPER_ADMIN" },
      id: { notIn: [user.id, ...extraExcludes] },
      OR: [
        {
          name: { contains: q, mode: "insensitive" as const },
          OR: [{ role: "ADMIN" }, { tournaments: { some: {} } }, { collaborations: { some: {} } }],
        },
        { email: emailEquals(q) },
      ],
    };

    const [entries, total] = await Promise.all([
      db.user.findMany({
        where,
        select: { id: true, name: true, email: true },
        take: limit,
        skip: offset,
        orderBy: { name: "asc" },
      }),
      db.user.count({ where }),
    ]);

    return NextResponse.json({ entries, total });
  },
);
