import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { isFuzzyAliasCandidate } from "@/lib/arbiter/aggregate";
import { authed, route } from "@/lib/api/route";

const SUGGEST_LIMIT = 10;

export const GET = route(
  "GET /api/me/aliases/suggest",
  { ns: "apiError" },
  async () => {
    const { user } = authed(await requireAuth());

    // Suggestions enumerate the catalog of unclaimed aliases. Restrict to the
    // manage tier — same trust scope as POST /api/me/aliases.
    if (!canManageTournaments(user.role)) {
      const te = await getTranslations("apiError");
      return NextResponse.json({ error: te("forbidden") }, { status: 403 });
    }

    // Look at every unclaimed alias; for small N this is fine. Filter in JS to
    // reuse isFuzzyAliasCandidate (Prisma can't express it without raw SQL).
    const aliases = await db.arbiterAlias.findMany({
      where: { userId: null },
      select: { id: true, normalizedName: true, rawNames: true },
      take: 1000,
    });

    const suggestions = aliases
      .filter((a) => isFuzzyAliasCandidate(user.name, a.normalizedName))
      .slice(0, SUGGEST_LIMIT);

    return NextResponse.json(suggestions);
  },
);
