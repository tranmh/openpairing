import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { computeExecuteAt, generateErasureSignature } from "@/lib/profile/erasure";
import { authed, route } from "@/lib/api/route";

type Params = { key: string };

/**
 * Create a profile-erasure request (Article 17). Requires the requester to
 * own the claim on the profile (PlayerProfile.claimedByUserId matches session).
 */
export const POST = route<Params>(
  "POST /api/public/profile/[key]/erase",
  { ns: "apiError" },
  async (_request, { key }) => {
    const t = await getTranslations("apiError");
    const userId = authed(await requireAuth()).user.id;

    const profile = await db.playerProfile.findUnique({ where: { profileKey: key } });
    if (!profile) return NextResponse.json({ error: t("notFound") }, { status: 404 });
    if (profile.claimedByUserId !== userId) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    // Idempotent: if a non-executed, non-cancelled request exists, return it.
    const existing = await db.profileErasureRequest.findFirst({
      where: { profileId: profile.id, executedAt: null, cancelledAt: null },
    });
    if (existing) {
      return NextResponse.json({ id: existing.id, executeAt: existing.executeAt });
    }

    const now = new Date();
    const request = await db.profileErasureRequest.create({
      data: {
        profileId: profile.id,
        executeAt: computeExecuteAt(now),
        signature: generateErasureSignature(profile.profileKey, now),
      },
    });
    return NextResponse.json({ id: request.id, executeAt: request.executeAt }, { status: 201 });
  },
);

/**
 * Cancel a pending erasure request. Requires the same ownership check.
 */
export const DELETE = route<Params>(
  "DELETE /api/public/profile/[key]/erase",
  { ns: "apiError" },
  async (_request, { key }) => {
    const t = await getTranslations("apiError");
    const userId = authed(await requireAuth()).user.id;

    const profile = await db.playerProfile.findUnique({ where: { profileKey: key } });
    if (!profile) return NextResponse.json({ error: t("notFound") }, { status: 404 });
    if (profile.claimedByUserId !== userId) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    const updated = await db.profileErasureRequest.updateMany({
      where: { profileId: profile.id, executedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    return NextResponse.json({ cancelled: updated.count });
  },
);
