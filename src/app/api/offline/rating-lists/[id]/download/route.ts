import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { exit, route } from "@/lib/api/route";
import { tracked } from "@/lib/offline/activity";
import { claimDownloadSlot, listOfflineRatingLists, ratingListEtag, ratingListStream } from "@/lib/offline/rating-list-serve";
import { isSyncServerOn } from "@/lib/offline/sync-server";
import { requireArbiterAccount } from "../../../../tournaments/[id]/offline/_shared";

type Params = { id: string };

/** Downloads per user and 10 minutes (a resume is a new request). */
const DOWNLOAD_RATE = { max: 20, windowMs: 10 * 60_000 } as const;

/**
 * One rating list as a gzip NDJSON stream (wire format:
 * src/lib/offline/rating-list-transfer.ts), from `?after=<entry id>` (a
 * resumed download). An arbiter account (ARBITER, ADMIN, SUPER_ADMIN) — any
 * other signed-in account gets 403 ARBITER_ACCOUNT_REQUIRED (docs/plans/
 * offline-arbiter-activity.md); 404 unless `offline.syncEnabled` is on or for
 * a list not on offer; 429 past the rate limit or while the same user's other
 * download runs (one at a time: the download is heavy). Recorded per account
 * as `ratingListDownload`, once per download: a resume (`?after=`) is the
 * same download and is not recorded.
 */
export const GET = tracked("ratingListDownload", route<Params>("GET /api/offline/rating-lists/[id]/download", { ns: "common" }, async (request, { id }) => {
  if (!(await isSyncServerOn())) exit(new NextResponse(null, { status: 404 }));
  const after = new URL(request.url).searchParams.get("after");
  const { userId } = await requireArbiterAccount(request, { targetType: "ratingList", targetId: id, skip: after !== null });
  const list = (await listOfflineRatingLists(db)).find((l) => l.id === id);
  if (!list) return new NextResponse(null, { status: 404 });
  if (after !== null && !/^[A-Za-z0-9_-]{1,40}$/.test(after)) return new NextResponse(null, { status: 400 });
  const t = await getTranslations("offlineSync");
  const rl = await consumeRateLimit(`offline-rating-list:${userId}`, DOWNLOAD_RATE.max, DOWNLOAD_RATE.windowMs);
  if (!rl.allowed) return NextResponse.json({ error: t("errors.RATE_LIMITED"), code: "RATE_LIMITED" }, { status: 429 });
  const slot = claimDownloadSlot(userId);
  if (!slot) return NextResponse.json({ error: t("errors.DOWNLOAD_RUNNING"), code: "DOWNLOAD_RUNNING" }, { status: 429 });
  return new Response(ratingListStream(db, list, after, slot.release), {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "content-encoding": "gzip",
      "cache-control": "no-store",
      etag: ratingListEtag(list, after),
      "x-entry-count": String(list.entryCount),
    },
  });
}));
