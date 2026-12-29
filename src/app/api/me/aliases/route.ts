import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { aliasClaimSchema } from "@/lib/validations/profile";
import { normalizeArbiterName } from "@/lib/arbiter/normalize";
import { findAliasByLegacyKey } from "@/lib/arbiter/upsert-alias";
import { authed, parseBody, route } from "@/lib/api/route";

export const GET = route(
  "GET /api/me/aliases",
  { ns: "apiError" },
  async () => {
    const { user } = authed(await requireAuth());

    const aliases = await db.arbiterAlias.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        normalizedName: true,
        rawNames: true,
        claimedAt: true,
      },
      orderBy: { normalizedName: "asc" },
    });
    return NextResponse.json(aliases);
  },
);

export const POST = route(
  "POST /api/me/aliases",
  { ns: "apiError" },
  async (request) => {
    const te = await getTranslations("apiError");

    const { user } = authed(await requireAuth());

    // Alias claims attribute historical tournaments to the claimer's public
    // arbiter profile. Restrict to the manage tier (ARBITER/ADMIN/SUPER_ADMIN)
    // to prevent any logged-in PLAYER from impersonating well-known TDs by name.
    if (!canManageTournaments(user.role)) {
      return NextResponse.json({ error: te("forbidden") }, { status: 403 });
    }

    const data = await parseBody(request, aliasClaimSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    let alias;
    if (data.aliasId) {
      alias = await db.arbiterAlias.findUnique({
        where: { id: data.aliasId },
      });
    } else if (data.rawName) {
      const normalised = normalizeArbiterName(data.rawName);
      if (!normalised) {
        return NextResponse.json(
          { error: "aliasNotFound" },
          { status: 404 }
        );
      }
      alias = await db.arbiterAlias.findUnique({
        where: { normalizedName: normalised },
      });
      if (!alias) {
        const legacy = await findAliasByLegacyKey(data.rawName.trim(), normalised);
        if (legacy) alias = await db.arbiterAlias.findUnique({ where: { id: legacy.id } });
      }
    }

    if (!alias) {
      return NextResponse.json({ error: "aliasNotFound" }, { status: 404 });
    }

    if (alias.userId && alias.userId !== user.id) {
      return NextResponse.json(
        { error: "aliasAlreadyClaimed" },
        { status: 409 }
      );
    }

    if (alias.userId === user.id) {
      return NextResponse.json(alias);
    }

    const updated = await db.arbiterAlias.update({
      where: { id: alias.id },
      data: { userId: user.id, claimedAt: new Date() },
    });
    return NextResponse.json(updated);
  },
);
