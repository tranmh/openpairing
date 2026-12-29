import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { refreshClubs } from "@/lib/clubs/refresh-clubs";
import { authed, route } from "@/lib/api/route";

/**
 * Admin-triggered rebuild of the materialized club directory from the current
 * rating-list data. Records a `JobRun` (kind CLUB_REFRESH) so the run shows up
 * alongside DWZ/FIDE syncs in the admin jobs view. The ranking directory has
 * its own sibling endpoint (/api/admin/rankings/refresh) — chaining both here
 * would double this request's runtime on a full database.
 */
export const POST = route(
  "POST /api/admin/clubs/refresh",
  { ns: "apiError" },
  async () => {
    const authResult = authed(await requireAdmin());

    const run = await db.jobRun.create({
      data: {
        kind: "CLUB_REFRESH",
        trigger: "MANUAL",
        status: "RUNNING",
        triggeredById: authResult.user.id,
      },
      select: { id: true },
    });

    try {
      const result = await refreshClubs();
      await db.jobRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
          output: `clubs=${result.clubCount} members=${result.totalMembers} emptied=${result.emptiedCount} geocoded=${result.geocodedCount}`,
          metadata: {
            clubCount: result.clubCount,
            totalMembers: result.totalMembers,
            emptiedCount: result.emptiedCount,
            geocodedCount: result.geocodedCount,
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
