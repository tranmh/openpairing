import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const DELETE = route<Params>(
  "DELETE /api/rating-lists/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");

    // Rating lists are shared by every tournament and feed the club directory: administrators only.
    authed(await requireAdmin());

    const ratingList = await db.ratingList.findUnique({ where: { id } });
    if (!ratingList) {
      return NextResponse.json({ error: tApi("ratingListNotFound") }, { status: 404 });
    }

    await db.ratingList.delete({ where: { id } });

    return NextResponse.json({ success: true });
  },
);
