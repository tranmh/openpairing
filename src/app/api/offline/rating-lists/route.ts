import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exit, route } from "@/lib/api/route";
import { tracked } from "@/lib/offline/activity";
import { listOfflineRatingLists } from "@/lib/offline/rating-list-serve";
import { isSyncServerOn } from "@/lib/offline/sync-server";
import { requireArbiterAccount } from "../../tournaments/[id]/offline/_shared";

/**
 * The rating lists the offline app may download (docs/plans/offline-single-
 * binary.md, Phase 3b, D): `{ lists: [{ id, type, validityPeriod,
 * importedAt, entryCount, contentHash, approxBytes }] }`. An arbiter account
 * (ARBITER, ADMIN, SUPER_ADMIN; cookie or token) — any other signed-in
 * account gets 403 ARBITER_ACCOUNT_REQUIRED (docs/plans/offline-arbiter-
 * activity.md); 404 unless `offline.syncEnabled` is on. Recorded per
 * account as `ratingListList` (a success at most once an hour per
 * installation: the binary's card asks again while a download runs).
 */
export const GET = tracked("ratingListList", route("GET /api/offline/rating-lists", { ns: "common" }, async (request) => {
  if (!(await isSyncServerOn())) exit(new NextResponse(null, { status: 404 }));
  await requireArbiterAccount(request, {});
  return NextResponse.json({ lists: await listOfflineRatingLists(db) });
}));
