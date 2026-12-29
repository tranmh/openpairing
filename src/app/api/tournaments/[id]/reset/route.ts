import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireOwnerPermission } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { resetStagePipeline } from "@/lib/stages/reset-pipeline";
import { authed, pass, readJson, route } from "@/lib/api/route";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/reset",
  { ns: "common" },
  async (request, { id }) => {
    const tc = await getTranslations("common");
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireOwnerPermission(authResult.permission));

    // A malformed body is the same 400 as a missing slug. `?? {}`: JSON
    // "null" parses to null; reading .confirmSlug off it must yield the 400
    // below, not a TypeError → 500.
    const body = ((await readJson(request, {
      ns: "tournamentApi",
      key: "slugConfirmationRequired",
    })) ?? {}) as { confirmSlug?: unknown };

    const confirmSlug = typeof body.confirmSlug === "string" ? body.confirmSlug : null;
    if (!confirmSlug) {
      return NextResponse.json(
        { error: tApi("slugConfirmationRequired") },
        { status: 400 },
      );
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { publicSlug: true, status: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }
    if (confirmSlug !== tournament.publicSlug) {
      return NextResponse.json(
        { error: tApi("slugDoesNotMatch") },
        { status: 400 },
      );
    }

    const backupId = await createAutoBackup(id, "RESET");

    // Capture pre-reset summary so the audit row carries what was wiped.
    const [roundCount, registrationCount, checkInCount] = await Promise.all([
      db.round.count({ where: { tournamentId: id } }),
      db.registration.count({ where: { tournamentId: id } }),
      db.checkIn.count({ where: { tournamentId: id } }),
    ]);

    // Tournament-wide operation in the global lock order (src/lib/rounds/
    // lock.ts, ./tournament-wide.ts): every round ascending, every player
    // (one statement; a player move writes registrations, check-ins and
    // forbidden pairs before its Tournament rows, which this deletes after
    // the Tournament row), the Tournament row, then the round set as a new
    // statement. A round committed while this waited (a generation that held
    // the Tournament row) is not among the locked ones: the transaction ends
    // before any write and runs again with it locked, so the reset never
    // leaves a round behind. A generation that comes later waits at its
    // Tournament step and refuses (its predecessor round is gone).
    //
    // A pipeline (more than one stage) also loses its playoff stages and has
    // its stage indexes closed again (`resetStagePipeline`): those writes
    // need the Stage rows FOR UPDATE, which a generation's Round insert holds
    // the key share of before its Tournament step — so the Stage and Team
    // rows are locked before the Tournament row, as a restore does
    // (`stagesAndTeams`). A single stage only gets its status back (no key
    // column), after the Tournament row.
    const pipeline = ((await db.stage.count({ where: { tournamentId: id } })) ?? 0) > 1;
    const lockOptions = {
      players: { mode: "update" as const },
      ...(pipeline ? { stagesAndTeams: true } : {}),
    };
    await rerunOnRoundSetChange((finalAttempt) =>
      db.$transaction(async (tx) => {
        const lock = await lockTournamentWide(tx, id, lockOptions);
        if (lock.roundsChanged && !finalAttempt) return RERUN;
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TOURNAMENT_RESET",
            entity: { type: "tournament", id },
            before: { status: tournament.status, roundCount, registrationCount, checkInCount },
            after: { status: "SETUP", roundCount: 0, registrationCount: 0, checkInCount: 0 },
            meta: { backupId },
          },
          tx,
        );
        await tx.round.deleteMany({ where: { tournamentId: id } });
        await tx.forbiddenPair.deleteMany({ where: { tournamentId: id } });
        await tx.registration.deleteMany({ where: { tournamentId: id } });
        await tx.checkIn.deleteMany({ where: { tournamentId: id } });
        await tx.magicLinkToken.deleteMany({ where: { tournamentId: id } });
        // koTotalRounds is the KO bracket size fixed when round 1 was
        // generated; the next round 1 must size the bracket afresh.
        await tx.tournament.update({
          where: { id },
          // Leaving COMPLETED clears the completion clock.
          data: { status: "SETUP", completedAt: null, koTotalRounds: null },
        });
        // The stages mirror the tournament's start (markStageActive) and close;
        // with every round gone they are all back to not started, and a
        // pipeline loses what its closes wrote (playoff stages, the rosters of
        // later stages). Stage rows after the Tournament row (global lock order).
        await resetStagePipeline(tx, id);
      }, TOURNAMENT_WRITE_TX),
    );

    return NextResponse.json({ success: true, backupId });
  },
);
