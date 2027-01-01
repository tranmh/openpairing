import { stagesAfter } from "@/lib/follow-up/links";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission, requireOwnerPermission } from "@/lib/auth-helpers";
import { autoAssignGroups } from "./_actions/auto-assign-groups";
import type { PutActionContext } from "./_actions/context";
import { setStatus } from "./_actions/set-status";
import { convertType } from "./_actions/convert-type";
import { updateSettings } from "./_actions/update-settings";
import { deleteAllTournamentImages } from "@/lib/images/service";
import { getTranslations } from "next-intl/server";
import { isStageError } from "@/lib/stages/types";
import { authed, blockResponse, pass, route } from "@/lib/api/route";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { stripReadOnlyPlayerFields } from "@/lib/player-read-only";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]",
  { ns: "common" },
  async (_request, { id }) => {
    const tc = await getTranslations("common");

    const authResult = authed(await requireTournamentReadAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      include: {
        // A defined order (finding 102 of docs/plans/offline-single-binary.md): the starting list, as
        // GET /players and GET /teams list them; `id` breaks a tie (an unsorted import: every rank 0).
        // Before: no ORDER BY — the heap order, insertion order until a row was updated.
        players: { orderBy: [{ startingRank: "asc" }, { id: "asc" }] },
        teams: { orderBy: [{ startingRank: "asc" }, { id: "asc" }] },
        roundsList: { orderBy: { roundNumber: "asc" } },
        tiebreakConfigs: { orderBy: { priority: "asc" } },
        createdBy: { select: { name: true, email: true } },
      },
    });

    if (!tournament) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    if (authResult.access === "READ_ONLY") {
      // Foreign arbiters may view the tournament but not its secrets: the
      // registration token grants invite-only signup, and the owner's email
      // is protected like collaborator emails (collaborators GET stays 403).
      // Player rows are likewise sanitized — the read-only trade-off covers
      // names/birth years/ratings only (docs/plans/arbiter-read-only-access.md):
      // email, registeredBy, claimCode and staffRemark go
      // (`@/lib/player-read-only`, shared with GET /players and the
      // dashboard players page).
      const { registrationToken: _registrationToken, ...safe } = tournament;
      return NextResponse.json({
        ...safe,
        createdBy: { name: tournament.createdBy.name },
        players: tournament.players.map(stripReadOnlyPlayerFields),
      });
    }

    return NextResponse.json(tournament);
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]",
  {
    ns: "common",
    // ZodError → 400 common.validationFailed + issues and the FIDE-mode
    // ApiError → { error: tournamentApi.<key>, code } come from route().
    onError: async (error) => {
      if (isStageError(error) && error.code === "CONVERSION_REQUIRES_SINGLE_STAGE" && error.tournamentId) {
        // A conversion after rounds raced a stage being added after its
        // pre-check; the transaction rolled back, so answer like the planner
        // would have (the conversion before round 1 checks its stages under
        // the lock itself and answers CONVERT_REPLACES_STAGE_PLAN).
        return blockResponse(
          { code: "CONVERT_MULTI_STAGE", error: { ns: "tournamentApi", key: "cannotConvertMultiStage" } },
          error.tournamentId,
        );
      }
    },
  },
  async (request, { id }) => {
    const tc = await getTranslations("common");
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    // JSON "null" is valid JSON and malformed JSON rejects — both must land
    // in the Zod 400 below (via parse({})), not crash `body.action` into the
    // catch-all 500.
    const body = (await request.json().catch(() => null)) ?? {};
    const ctx: PutActionContext = { id, request, body, authResult, tc, tE, tApi };

    // Handle auto-assign groups action for Scheveningen
    if (body.action === "autoAssignGroups") {
      return autoAssignGroups(ctx);
    }

    // Manual finish / reopen control. Lets an arbiter mark a tournament done
    // (or reopen it) explicitly, independent of the automatic round-completion
    // transition. Config permission is already enforced above.
    if (body.action === "setStatus") {
      return setStatus(ctx);
    }

    if (body.action === "convertType") {
      return convertType(ctx);
    }

    return updateSettings(ctx);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]",
  { ns: "common" },
  async (request, { id }) => {
    const tc = await getTranslations("common");
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireOwnerPermission(authResult.permission));

    const confirmSlug = new URL(request.url).searchParams.get("confirmSlug");
    if (!confirmSlug) {
      return NextResponse.json(
        { error: tApi("slugConfirmationRequired") },
        { status: 400 },
      );
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { publicSlug: true },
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

    // Intentionally NOT logging TOURNAMENT_DELETED to TournamentAuditEvent —
    // the audit table cascades from Tournament, so any row written here would
    // be erased in the same transaction. Deletion is recorded externally
    // (Postgres WAL, JobRun for admin actions); a self-cascading audit row
    // would be misleading and waste a write.
    //
    // A tournament-wide operation in the global lock order (src/lib/rounds/
    // lock.ts, src/lib/rounds/tournament-wide.ts): the delete cascades to
    // every round, the rows under them, the players, stages and teams, so it
    // locks the rounds (ascending), the players and the Stage and Team rows
    // first (FOR UPDATE, one statement each) and only then deletes the
    // Tournament row. Deleting the Tournament row first would hold it while
    // the cascade waits on a round whose writer (a rounds DELETE, a result
    // entry completing the round) waits on that row: a deadlock, a 500. No
    // NO KEY UPDATE lock on the Tournament row before the delete: its FOR
    // UPDATE waits for the key share of a generation's Round insert, and
    // that generation waits at its Tournament step for such a lock. A round
    // committed while this waited (not among the locked ones) re-runs the
    // transaction before anything is deleted.
    const deleteOne = (one: string) => rerunOnRoundSetChange((finalAttempt) =>
      db.$transaction(async (tx) => {
        const lock = await lockTournamentWide(tx, one, {
          players: { mode: "delete", playerId: null },
          stagesAndTeams: true,
          tournamentRow: false,
        });
        if (lock.roundsChanged && !finalAttempt) return RERUN;
        // The held rounds first (TeamPairing → Team is ON DELETE RESTRICT,
        // so a team match must be gone before its teams), then the
        // tournament; deleteMany: a concurrent DELETE that won answers 404,
        // not P2025.
        await tx.round.deleteMany({ where: { tournamentId: one } });
        return (await tx.tournament.deleteMany({ where: { id: one } })).count;
      }, TOURNAMENT_WRITE_TX),
    );
    // A tournament is deleted with its further stages, a stage with those after it: the last ones first.
    for (const later of await stagesAfter(id)) {
      await deleteOne(later);
      await deleteAllTournamentImages(later);
    }
    const deleted = await deleteOne(id);
    if (deleted === 0) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    // TournamentImage rows cascade with the tournament, but the stored blobs
    // (S3/MinIO or filesystem) are external — sweep the prefix so deleting a
    // tournament doesn't orphan its banner + gallery objects. Best-effort:
    // failure here must not fail the deletion the user just confirmed.
    await deleteAllTournamentImages(id);

    return NextResponse.json({ success: true });
  },
);
