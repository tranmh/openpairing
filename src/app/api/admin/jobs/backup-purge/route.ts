import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { startJobInBackground } from "@/lib/jobs/runner";
import { authed, route } from "@/lib/api/route";

export const POST = route(
  "POST /api/admin/jobs/backup-purge",
  { ns: "common" },
  async () => {
    // Destructive job (deletes old backups). Gated behind SUPER_ADMIN so a
    // tournament-running ADMIN can't trigger irreversible cleanup.
    const authResult = authed(await requireSuperAdmin());

    const { id } = await startJobInBackground({
      kind: "BACKUP_PURGE",
      trigger: "MANUAL",
      triggeredById: authResult.user.id,
      work: async (log) => {
        const { purgeOldTournamentBackups } = await import("@/lib/jobs/backup-purge");
        const result = await purgeOldTournamentBackups(log);
        return { metadata: { deletedCount: result.deletedCount } };
      },
    });

    return NextResponse.json({ id }, { status: 202 });
  },
);
