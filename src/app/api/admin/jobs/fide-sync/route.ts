import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { startJobInBackground } from "@/lib/jobs/runner";
import { fideSyncJobSchema as bodySchema } from "@/lib/validations/admin-jobs";
import { authed, route, validate } from "@/lib/api/route";

/**
 * Manual trigger for the FIDE sync job. Body picks which list type
 * (Standard / Rapid / Blitz). Returns the JobRun id immediately;
 * subscribe to /api/admin/jobs/[id]/stream to follow output live.
 */
export const POST = route(
  "POST /api/admin/jobs/fide-sync",
  { ns: "apiError" },
  async (request) => {
    const authResult = authed(await requireAdmin());

    const json = await request.json().catch(() => ({}));
    const { type } = validate(bodySchema, json, { ns: "apiError", key: "invalidInput" });

    const { id } = await startJobInBackground({
      kind: "FIDE_SYNC",
      trigger: "MANUAL",
      triggeredById: authResult.user.id,
      work: async (log) => {
        const { syncFideRatingList } = await import("@/lib/rating-lists/fide-sync");
        const result = await syncFideRatingList(type, log, true);
        return {
          metadata: {
            fideListType: type,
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
