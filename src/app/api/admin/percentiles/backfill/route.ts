import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { backfillPercentileSnapshots } from "@/lib/rankings/backfill-percentile-snapshots";
import { withRatingListSyncLock } from "@/lib/rating-lists/sync-lock";
import { percentileBackfillSchema as bodySchema } from "@/lib/validations/admin-jobs";
import { authed, route, validate } from "@/lib/api/route";

/**
 * Admin-triggered backfill of the Jahrgang-percentile history from the
 * rating-history change-log (sibling of /api/admin/rankings/refresh). Normally
 * runs once via the startup catch-up; this route exists to re-run it after the
 * fact (idempotent — already-covered months are skipped). Records a `JobRun`
 * (kind PERCENTILE_BACKFILL) and holds the rating-list sync lock so it never
 * interleaves with an import's own percentile capture.
 *
 * Optional JSON body:
 *   { "recompute": true }          rebuild already-populated months (after
 *                                  history was extended underneath them, e.g.
 *                                  the Portal64 legacy import)
 *   { "until": "2018-01-01T…Z" }   horizon bound — process only months
 *                                  strictly before this instant (slicing long
 *                                  backfills into observable chunks)
 * No body (or {}) keeps the previous skip-populated-months behavior.
 */
export const POST = route(
  "POST /api/admin/percentiles/backfill",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");
    const authResult = authed(await requireAdmin());

    let body: unknown = {};
    const raw = await request.text();
    if (raw.trim() !== "") {
      try {
        body = JSON.parse(raw);
      } catch {
        return NextResponse.json({ error: tApi("invalidJson") }, { status: 400 });
      }
    }
    const options = validate(bodySchema, body, { ns: "apiError", key: "validationFailed" });

    const run = await db.jobRun.create({
      data: {
        kind: "PERCENTILE_BACKFILL",
        trigger: "MANUAL",
        status: "RUNNING",
        triggeredById: authResult.user.id,
      },
      select: { id: true },
    });

    try {
      const lines: string[] = [];
      const result = await withRatingListSyncLock(
        "Percentile Backfill (manual)",
        (line) => lines.push(line),
        () => backfillPercentileSnapshots((line) => lines.push(line), options),
      );
      await db.jobRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
          output: lines.join("\n"),
          metadata: {
            monthsEvaluated: result.monthsEvaluated,
            monthsSkipped: result.monthsSkipped,
            inserted: result.inserted,
          },
        },
      });
      return NextResponse.json(result);
    } catch (error) {
      // Record the failure on the JobRun, then let route() answer the
      // alerting 500 apiError.internalServerError.
      await db.jobRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          error: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  },
);
