import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { backupSchema } from "@/lib/validations/backup";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { restoreTournamentFromBackup } from "@/lib/backup-restore";
import { restoreTestCopyOverRealBlock } from "@/lib/test-copy";
import { isOwnBackup } from "@/lib/backup-target";
import { authed, blocked, pass, route, validate } from "@/lib/api/route";

type Params = { id: string; backupId: string };

// GET returns a raw JSON download; route() passes it through untouched.
export const GET = route<Params>(
  "GET /api/tournaments/[id]/backups/[backupId]",
  { ns: "common" },
  async (_request, { id, backupId }) => {
    const tc = await getTranslations("common");
    authed(await requireTournamentAccess(id));

    const backup = await db.tournamentBackup.findUnique({
      where: { id: backupId },
    });

    if (!backup || backup.tournamentId !== id) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    const data = backup.data as Record<string, unknown>;
    const tournamentName = (data.tournament as Record<string, unknown>)?.name ?? "tournament";
    const filename = `${String(tournamentName).replace(/[^a-zA-Z0-9]/g, "_")}_backup_${backup.createdAt.toISOString().slice(0, 19).replace(/:/g, "-")}.json`;

    return new NextResponse(JSON.stringify(backup.data, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/backups/[backupId]",
  { ns: "common" },
  async (_request, { id, backupId }) => {
    const tc = await getTranslations("common");
    const { permission } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const backup = await db.tournamentBackup.findUnique({
      where: { id: backupId },
    });

    if (!backup || backup.tournamentId !== id) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    const data = validate(backupSchema, backup.data, { ns: "tournamentApi", key: "invalidBackupData" });
    const tournamentId = id;

    // A test copy's backup never lands on a real tournament (class ii, no
    // acknowledgement lifts it). A stored backup is normally the tournament's
    // own, so this guards backups that reached the row some other way.
    const target = await db.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, name: true, type: true, isTestCopy: true },
    });
    const refusal = target ? restoreTestCopyOverRealBlock(target, data.tournament) : null;
    if (refusal) blocked(refusal, tournamentId);

    // A restore is always undoable: the current state is stored first
    // (BEFORE_RESTORE, whatever the autoBackup switch says); no snapshot, no restore.
    await createRestoreSafetyBackup(id);

    const restoreNotes = await restoreTournamentFromBackup(db, tournamentId, data, {
      // A stored backup is the tournament's own (an older one names no
      // tournament): its profile links come back (src/lib/backup-fields.ts).
      sameTournament: target ? isOwnBackup(target, data.tournament, { stored: true }) : false,
    });

    // Team leagues, Phase 5 review m21: what could not come back as it was
    // (officials, invitations, match reports) — the dialogs show it.
    return NextResponse.json({ success: true, restoreNotes });
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/backups/[backupId]",
  { ns: "common" },
  async (_request, { id, backupId }) => {
    const tc = await getTranslations("common");
    authed(await requireTournamentAccess(id));

    const backup = await db.tournamentBackup.findUnique({
      where: { id: backupId },
      select: { tournamentId: true },
    });

    if (!backup || backup.tournamentId !== id) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    await db.tournamentBackup.delete({ where: { id: backupId } });

    return NextResponse.json({ success: true });
  },
);
