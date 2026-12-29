import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { startJobInBackground } from "@/lib/jobs/runner";
import { authed, route } from "@/lib/api/route";

/**
 * Manual trigger for the DWZ sync job. Returns the JobRun id immediately;
 * subscribe to /api/admin/jobs/[id]/stream to follow output live.
 */
export const POST = route(
  "POST /api/admin/jobs/dwz-sync",
  { ns: "common" },
  async () => {
    const authResult = authed(await requireAdmin());

    const { id } = await startJobInBackground({
      kind: "DWZ_SYNC",
      trigger: "MANUAL",
      triggeredById: authResult.user.id,
      work: async (log) => {
        const { syncDwzRatingList } = await import("@/lib/rating-lists/dwz-sync");
        const result = await syncDwzRatingList(log, true);
        return {
          metadata: {
            playerCount: result.playerCount,
            validityPeriod: result.validityPeriod,
            skipped: result.skipped,
          },
        };
      },
    });

    return NextResponse.json({ id }, { status: 202 });
  },
);
