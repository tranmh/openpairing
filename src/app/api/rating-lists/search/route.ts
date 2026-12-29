import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import {
  parseSearchParams,
  isValidType,
  isTermLongEnough,
  searchRatingEntries,
} from "@/lib/rating-lists/search-query";
import { authed, route } from "@/lib/api/route";

export const GET = route(
  "GET /api/rating-lists/search",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    authed(await requireAuth());

    const { searchParams } = new URL(request.url);
    const params = parseSearchParams(searchParams);

    if (!isValidType(params.type)) {
      return NextResponse.json({ error: tApi("invalidTypeFilter") }, { status: 400 });
    }

    if (!isTermLongEnough(params)) {
      return NextResponse.json(
        { error: tApi("ratingSearchTooShort") },
        { status: 400 },
      );
    }

    const result = await searchRatingEntries(params);
    return NextResponse.json(result);
  },
);
