import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";
import { CSV_BOM, toCsv } from "@/lib/export/csv";
import { isOfflineProfile } from "@/lib/offline/profile";
import { offlineDailyCsvRows } from "@/lib/offline/stats-read";

/**
 * Admin → System, "Offline version": the daily counts of the last 90 days as
 * CSV (day, kind, app version, system, count; docs/plans/offline-single-
 * binary.md, Phase 3c). SUPER_ADMIN, like the rest of the system page. Every
 * value is a fixed word, a validated version (starts with a letter or digit)
 * or a number: nothing a spreadsheet reads as a formula. 404 in the offline
 * profile.
 */
export const GET = route("GET /api/offline/stats/daily.csv", { ns: "common" }, async () => {
  if (isOfflineProfile()) return new NextResponse(null, { status: 404 });
  authed(await requireSuperAdmin());
  const csv = CSV_BOM + toCsv(await offlineDailyCsvRows(db));
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="offline-daily.csv"',
      "cache-control": "no-store",
    },
  });
});
