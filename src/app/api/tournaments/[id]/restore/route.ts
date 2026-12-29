import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { backupSchema } from "@/lib/validations/backup";
import { restoreTournamentFromBackup } from "@/lib/backup-restore";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { restoreTestCopyOverRealBlock } from "@/lib/test-copy";
import { isOwnBackup, restoreOtherTournamentBlock } from "@/lib/backup-target";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { authed, blocked, pass, readJson, route, validate } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/restore",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const body = await readJson(request);
    const data = validate(backupSchema, body, {
      ns: "tournamentApi",
      key: "invalidBackupFormat",
    });
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });

    const tournamentId = id;

    // Decided from the target's row before anything is written.
    const target = await db.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        id: true,
        name: true,
        type: true,
        // An older upload without a tournament id is this tournament's own only
        // with its name, type and start date (src/lib/backup-target.ts).
        dateFrom: true,
        isTestCopy: true,
        _count: { select: { players: true, roundsList: true } },
      },
    });
    // A test copy's backup never lands on a real tournament (class ii, no
    // acknowledgement lifts it).
    const refusal = target ? restoreTestCopyOverRealBlock(target, data.tournament) : null;
    if (refusal) blocked(refusal, tournamentId);
    // Another tournament's backup replaces this one entirely (altbach-day
    // FINDING-26): asked first, naming both (class i, RESTORE_OTHER_TOURNAMENT).
    const other = target
      ? restoreOtherTournamentBlock(
          {
            id: target.id,
            name: target.name,
            type: target.type,
            dateFrom: target.dateFrom,
            players: target._count.players,
            rounds: target._count.roundsList,
          },
          data,
          { stored: false },
        )
      : null;
    if (other && !isAcknowledged(other, acks)) blocked(other, tournamentId);
    const sameTournament = target ? isOwnBackup(target, data.tournament, { stored: false }) : false;

    // A restore is always undoable: the current state is stored first
    // (BEFORE_RESTORE, whatever the autoBackup switch says); no snapshot, no restore.
    await createRestoreSafetyBackup(tournamentId);

    const restoreNotes = await restoreTournamentFromBackup(db, tournamentId, data, {
      // The tournament's own backup brings its profile links back; another
      // tournament's does not (src/lib/backup-fields.ts, BackupWriteContext).
      sameTournament,
      // Audit-log the restore atomically with the mutation. Only this route
      // (uploaded-file restore) does this — see the drift note on
      // `RestoreTournamentOptions.beforeDelete`.
      beforeDelete: async (tx) => {
        await logAudit(
          {
            tournamentId,
            actor: userActor(authResult.session),
            type: "TOURNAMENT_RESTORED",
            entity: { type: "tournament", id: tournamentId },
            meta: {
              playerCount: data.players?.length ?? 0,
              roundCount: data.rounds?.length ?? 0,
              teamCount: data.teams?.length ?? 0,
            },
          },
          tx,
        );
        if (other) {
          await logAudit(
            {
              tournamentId,
              actor: userActor(authResult.session),
              type: "BLOCK_OVERRIDDEN",
              entity: { type: "tournament", id: tournamentId },
              meta: { block: other.code, action: "restoreBackup", ...(other.params ?? {}) },
            },
            tx,
          );
        }
      },
    });

    // Team leagues, Phase 5 review m21: what could not come back as it was
    // (officials, invitations, match reports) — the dialogs show it.
    return NextResponse.json({ success: true, restoreNotes });
  },
);
