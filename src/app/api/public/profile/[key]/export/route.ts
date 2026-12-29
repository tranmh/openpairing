import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { buildExport } from "@/lib/profile/export";
import { authed, route } from "@/lib/api/route";

type Params = { key: string };

/**
 * Right to data portability (Article 20). Returns a signed JSON payload of
 * everything tied to the profile key. Requires the requester to own the
 * claim on the profile.
 */
export const GET = route<Params>(
  "GET /api/public/profile/[key]/export",
  { ns: "apiError" },
  async (_request, { key }) => {
    const t = await getTranslations("apiError");
    const userId = authed(await requireAuth()).user.id;

    const profile = await db.playerProfile.findUnique({ where: { profileKey: key } });
    // Article-20 portability requires an owned claim. Refuse when the profile
    // is unclaimed (would otherwise leak PII for any profileKey to any
    // authenticated user) or when the caller is not the claim owner.
    if (!profile || profile.claimedByUserId !== userId) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    const exportData = await buildExport(key);
    if (!exportData) {
      return NextResponse.json({ error: t("noDataForProfileKey") }, { status: 404 });
    }

    return new Response(JSON.stringify(exportData, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="profile-export-${encodeURIComponent(key)}.json"`,
      },
    });
  },
);
