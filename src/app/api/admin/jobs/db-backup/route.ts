import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { startJobInBackground } from "@/lib/jobs/runner";
import { authed, route } from "@/lib/api/route";

export const POST = route(
  "POST /api/admin/jobs/db-backup",
  { ns: "common" },
  async () => {
    const authResult = authed(await requireAdmin());

    const { id } = await startJobInBackground({
      kind: "DB_BACKUP",
      trigger: "MANUAL",
      triggeredById: authResult.user.id,
      work: async (log) => {
        const { runDbBackup } = await import("@/lib/jobs/db-backup");
        const result = await runDbBackup(log);
        return {
          metadata: {
            filename: result.filename,
            sizeBytes: result.sizeBytes,
          },
        };
      },
    });

    return NextResponse.json({ id }, { status: 202 });
  },
);
