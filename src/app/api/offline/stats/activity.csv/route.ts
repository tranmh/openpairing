import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route, validate } from "@/lib/api/route";
import { CSV_BOM, toCsv } from "@/lib/export/csv";
import { isOfflineProfile } from "@/lib/offline/profile";
import { CSV_MAX_WINDOW_DAYS, activityCsvQuerySchema, activityCsvRows, csvWindow } from "@/lib/offline/activity-read";

/**
 * Admin → System, "Offline version" → Arbiters: the per-account activity log
 * as CSV (docs/plans/offline-arbiter-activity.md, Phase 3). SUPER_ADMIN, like
 * the rest of the system page; 404 in the offline profile.
 *
 * Query: `userId` (one account, else every account), `from` / `to` (whole
 * UTC days `YYYY-MM-DD`, inclusive; default the last 90 days up to today).
 * A window longer than 366 days, or `from` after `to`, answers 400 with a
 * `code` — never a silently cut file. Every cell is neutralised against
 * spreadsheet formulas (`csvSafeCell`: device labels and target names are
 * typed by arbiters).
 */
export const GET = route("GET /api/offline/stats/activity.csv", { ns: "common" }, async (request) => {
  if (isOfflineProfile()) return new NextResponse(null, { status: 404 });
  authed(await requireSuperAdmin());
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const query = validate(activityCsvQuerySchema, params, { ns: "common", key: "validationFailed" });
  const window = csvWindow(query);
  if ("refused" in window) {
    const t = await getTranslations("common");
    const tooLong = window.refused === "tooLong";
    return NextResponse.json(
      {
        error: t("validationFailed"),
        code: tooLong ? "CSV_WINDOW_TOO_LONG" : "CSV_WINDOW_ORDER",
        details: tooLong ? `the window may span at most ${CSV_MAX_WINDOW_DAYS} days` : "from must not be after to",
      },
      { status: 400 },
    );
  }
  const rows = await activityCsvRows(db, { userId: query.userId, from: window.from, to: window.to });
  const who = query.userId ? `-${query.userId.replace(/[^A-Za-z0-9_-]/g, "")}` : "";
  return new NextResponse(CSV_BOM + toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="offline-activity${who}-${window.fromDay}-${window.toDay}.csv"`,
      "cache-control": "no-store",
    },
  });
});
