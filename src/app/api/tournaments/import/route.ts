import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, canManageTournaments } from "@/lib/auth-helpers";
import { backupSchema } from "@/lib/validations/backup";
import { buildTournamentData, healStagesAfterRestore } from "@/lib/backup";
import { planBackupRows, writeBackupRows } from "@/lib/backup-write";
import { rebuildOnlineMirror } from "@/lib/online/mirror";
import { newRowId } from "@/lib/row-id";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { generateSlug } from "@/lib/slug";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { getTranslations } from "next-intl/server";
import { authed, isRouteExit, parseBody, route } from "@/lib/api/route";
import { errorResponse } from "@/lib/api-error";

export const POST = route(
  "POST /api/tournaments/import",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    // Local catch: an import failure alerts as IMPORT_FAILED with its own
    // fingerprint, which the route() 500 cannot express.
    try {
      const { user } = authed(await requireAuth());
      if (!canManageTournaments(user.role)) {
        return errorResponse(403, tApi("forbidden"), {
          route: "POST /api/tournaments/import",
          userId: user.id,
        });
      }

      const data = await parseBody(request, backupSchema, {
        ns: "apiError",
        key: "invalidBackupFormat",
      });

      // Every row of the backup, ids made up front: an import is a new
      // tournament in another context, so no profile link or claim code
      // travels (the user-link rule, src/lib/backup-fields.ts).
      const tournamentId = newRowId();
      const plan = planBackupRows(tournamentId, data as Record<string, unknown>, {
        sameTournament: false,
        existingUserIds: new Set(),
      });

      const newTournament = await db.$transaction(async (tx) => {
        const tournamentData = buildTournamentData(data.tournament, data.rounds);
        const tournament = await tx.tournament.create({
          data: {
            ...tournamentData,
            id: tournamentId,
            name: `${tournamentData.name} (Imported)`,
            isInviteOnly: false,
            registrationToken: null,
            publicSlug: generateSlug(tournamentData.name),
            createdById: user.id,
            // A plain column (no foreign key): the host's new id is known up front.
            rrHostPlayerId: plan.tournament.rrHostPlayerId,
            // The backup of a test copy imports as a test copy: DRAFT, never
            // public (docs/plans/arbiter-flexibility.md, Phase 6).
            ...(data.tournament.isTestCopy === true
              ? { isTestCopy: true, visibility: "DRAFT" as const }
              : {}),
          },
        });

        // Batched, parents first (BACKUP_WRITE_ORDER): the same writer as the
        // two restore routes.
        await writeBackupRows(tx, plan);
        // The online games' mirror (public Games tab, PGN), from the games just written.
        if (plan.onlineGame.length > 0) await rebuildOnlineMirror(tx, tournamentId);

        return tournament;
      }, TOURNAMENT_WRITE_TX);

      // Pre-pipeline backups carry no `stages`: recreate the implicit stage and
      // stamp stage-less rounds. No-op when the backup restored real stages.
      await healStagesAfterRestore(newTournament);

      // The backup preserves the original status field, which can disagree with
      // the imported rounds (e.g. an all-rounds-COMPLETED event imported as
      // IN_PROGRESS would show "Laufend" forever). Recompute from the rounds.
      // Best-effort: the import already committed, so don't fail on a hiccup.
      // An import is not a finish: no completion hook (badges).
      await syncTournamentStatus(newTournament.id, db, { imported: true }).catch((e) => {
        console.warn("syncTournamentStatus failed after backup import:", e);
      });

      return NextResponse.json({ id: newTournament.id }, { status: 201 });
    } catch (err) {
      if (isRouteExit(err)) throw err;
      console.error("[import] Failed to import tournament:", err);
      return errorResponse(500, tApi("internalServerError"), {
        route: "POST /api/tournaments/import",
        category: "IMPORT_FAILED",
        fingerprintKey: `tournament-backup-import|${err instanceof Error ? err.name : typeof err}`,
        error: err,
        details: { source: "tournament-backup" },
      });
    }
  },
);
