import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { refreshRankings } from "@/lib/rankings/refresh-rankings";
import { authed, route } from "@/lib/api/route";

/**
 * Admin-triggered rebuild of the materialized ranking directory (sibling of
 * /api/admin/clubs/refresh — deliberately separate: each rebuild takes ~1min
 * on a full database, so one request never pays for both). Records a `JobRun`
 * (kind RANKING_REFRESH) so the run shows up alongside DWZ/FIDE syncs.
 *
 * NOTE: rankings join Club rows for region data — when healing both manually,
 * refresh clubs first.
 */
export const POST = route(
  "POST /api/admin/rankings/refresh",
  { ns: "apiError" },
  async () => {
    const authResult = authed(await requireAdmin());

    const run = await db.jobRun.create({
      data: {
        kind: "RANKING_REFRESH",
        trigger: "MANUAL",
        status: "RUNNING",
        triggeredById: authResult.user.id,
      },
      select: { id: true },
    });

    try {
      const result = await refreshRankings();
      await db.jobRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
          output: `persons=${result.personCount} dwz=${result.dwzCount} fideOnly=${result.fideOnlyCount} active=${result.activeCount} region=${result.regionMatchedCount} percentile=${result.percentileCount} delta12m=${result.deltaCount}`,
          metadata: {
            personCount: result.personCount,
            dwzCount: result.dwzCount,
            fideOnlyCount: result.fideOnlyCount,
            activeCount: result.activeCount,
            regionMatchedCount: result.regionMatchedCount,
            percentileCount: result.percentileCount,
            deltaCount: result.deltaCount,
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
