import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const DELETE = route<Params>(
  "DELETE /api/me/aliases/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const te = await getTranslations("apiError");

    const { user } = authed(await requireAuth());

    const alias = await db.arbiterAlias.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });

    if (!alias) {
      return NextResponse.json({ error: te("notFound") }, { status: 404 });
    }

    if (alias.userId !== user.id) {
      return NextResponse.json({ error: te("forbidden") }, { status: 403 });
    }

    // Unclaim — keep the row so the alias survives for backfill linking; only
    // strip the user link.
    await db.arbiterAlias.update({
      where: { id },
      data: { userId: null, claimedAt: null },
    });

    return NextResponse.json({ ok: true });
  },
);
