import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { startJobInBackground } from "@/lib/jobs/runner";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * Manually sync one feed now. Returns the JobRun id immediately; follow output
 * via /api/admin/jobs/[id]/stream. Works regardless of the feed's schedule /
 * ACTIVE status (an admin can test a PAUSED feed).
 */
export const POST = route<Params>(
  "POST /api/admin/ingest-feeds/[id]/sync",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    const auth = authed(await requireSuperAdmin());

    const feed = await db.ingestFeed.findUnique({ where: { id } });
    if (!feed) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    const { id: jobId } = await startJobInBackground({
      kind: "INGEST_SYNC",
      trigger: "MANUAL",
      triggeredById: auth.user.id,
      work: async (log) => {
        const { runFeedSync } = await import("@/lib/ingest/sync");
        const result = await runFeedSync(feed, log);
        return { metadata: { ...result } };
      },
    });

    return NextResponse.json({ jobId }, { status: 202 });
  },
);
