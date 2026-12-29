import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { backfillMilestoneCrossings } from "@/lib/rankings/backfill-milestone-crossings";
import { withRatingListSyncLock } from "@/lib/rating-lists/sync-lock";
import { authed, route } from "@/lib/api/route";

/**
 * Admin-triggered backfill of the milestone-crossing history from the
 * rating-history change-log (sibling of /api/admin/percentiles/backfill).
 * Normally runs once via the startup catch-up; this route exists to re-run it
 * after the fact (idempotent — ON CONFLICT DO NOTHING + the heal pass). Records
 * a JobRun (kind MILESTONE_BACKFILL) and holds the rating-list sync lock so it
 * never interleaves with an import's own crossing capture.
 */
export const POST = route(
  "POST /api/admin/milestones/backfill",
  { ns: "apiError" },
  async () => {
    const authResult = authed(await requireAdmin());

    const run = await db.jobRun.create({
      data: {
        kind: "MILESTONE_BACKFILL",
        trigger: "MANUAL",
        status: "RUNNING",
        triggeredById: authResult.user.id,
      },
      select: { id: true },
    });

    try {
      const lines: string[] = [];
      const result = await withRatingListSyncLock(
        "Milestone Backfill (manual)",
        (line) => lines.push(line),
        () => backfillMilestoneCrossings((line) => lines.push(line)),
      );
      await db.jobRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
          output: lines.join("\n"),
          metadata: {
            typesEvaluated: result.typesEvaluated,
            inserted: result.inserted,
            healed: result.healed,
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
