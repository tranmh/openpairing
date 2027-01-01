/** A refusal of the join-request routes in words. */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit } from "@/lib/api/route";
import type { ClubJoinError } from "@/lib/clubs/join-requests";

export async function refuseJoin(code: ClubJoinError, status = 409): Promise<never> {
  const t = await getTranslations("clubJoin");
  exit(NextResponse.json({ error: t(`errors.${code}`), code }, { status }));
}
