/** Shared by the club rating routes: a refusal in words and the missing-row answers. */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit } from "@/lib/api/route";
import type { ClubRatingError } from "@/lib/club-rating/error-keys";

export async function refuseClubRating(code: ClubRatingError, status = 409): Promise<never> {
  const t = await getTranslations("clubRating");
  exit(NextResponse.json({ error: t(`errors.${code}`), code }, { status }));
}

export async function clubRowNotFound(): Promise<never> {
  const te = await getTranslations("apiError");
  exit(NextResponse.json({ error: te("notFound") }, { status: 404 }));
}
