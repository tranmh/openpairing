import { deleteSheetsOf } from "@/lib/score-sheets/store";
import { NextResponse } from "next/server";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { deletePlayerInLineupBlock, lineupRoundsNaming } from "@/lib/league/lineup-delete";
import { db } from "@/lib/db";
import {
  playerFormSchema,
  playerPatchSchema,
  normalizeBirthDate,
  remarkData,
} from "@/lib/validations/player";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import {
  PLAYER_AUDIT_FIELDS,
  atStartDeltaOf,
  atStartSyncFor,
  isManualRatingUpdate,
  isTitleChange,
  buildPlayerPatchData,
  deletePlayerWithGamesBlock,
  loadPlayerGames,
  needsRatingTitleGate,
  playerPatchAudit,
  ratingDeltaOf,
} from "@/lib/player-update";
import { authed, blocked, exit, isRecordNotFound, readJson, route, validate } from "@/lib/api/route";
import { lockForPlayerDeletion, PLAYER_DELETION_ATTEMPTS } from "@/lib/rounds/player-deletion";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { createAutoBackup } from "@/lib/backup";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { activeElsewhereBlock, loadActiveElsewhere, type ActiveElsewhere } from "@/lib/event/active-elsewhere";
import { noticePayload } from "@/lib/api/late-entry";
import { fixedBoardOwner } from "@/lib/player-fixed-board";
import { loadReinstatedNotice } from "@/lib/late-entry/reinstated";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { findWamGroupChangeBlock } from "@/lib/wam/group-change";

type Params = { id: string; playerId: string };

/**
 * Prisma P2025 (record to update/delete not found) → 404 playerNotFound,
 * as the hand-written catch blocks of all three handlers did.
 */
async function playerNotFoundOnP2025(error: unknown): Promise<Response | undefined> {
  if (isRecordNotFound(error)) {
    const tApi = await getTranslations("tournamentApi");
    return NextResponse.json({ error: tApi("playerNotFound") }, { status: 404 });
  }
  return undefined;
}

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/players/[playerId]",
  { ns: "common", onError: playerNotFoundOnP2025 },
  async (request, { id, playerId }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const body = await readJson(request);
    // `refreezeAtStart` is a directive, not a Player column — strip it before
    // the spread into Prisma data below.
    const { refreezeAtStart, ...validated } = validate(playerFormSchema, body, {
      ns: "common",
      key: "validationFailed",
    });

    const existing = await db.player.findUnique({
      where: { id: playerId, tournamentId: id },
      select: {
        ...PLAYER_AUDIT_FIELDS,
        ratingNationalAtStart: true,
        ratingInternationalAtStart: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: tApi("playerNotFound") }, { status: 404 });
    }

    const boardOwner = await fixedBoardOwner(db, id, validated.boardNumberPair, playerId);
    if (boardOwner !== null) {
      return NextResponse.json(
        { error: tApi("fixedBoardTaken", { board: validated.boardNumberPair!, name: boardOwner }) },
        { status: 400 },
      );
    }

    // Freeze policy and the refreeze escape hatch (atStartSyncFor).
    const atStartSync = atStartSyncFor(refreezeAtStart, existing, validated);

    const roundCount = await db.round.count({
      where: { tournamentId: id, status: { not: "PENDING" } },
    });

    const ratingDelta = ratingDeltaOf(existing, validated);
    const atStartDelta = atStartDeltaOf(refreezeAtStart, existing, validated);

    // FIDE Mode hard lock on rating / title edits after round 1
    // (needsRatingTitleGate). `breakGlass: true` in the body irreversibly
    // revokes the mode (inside the transaction below) and proceeds. Throws
    // 409 + FIDE_MODE_LOCKED otherwise — route() maps the ApiError to its
    // status with { error: tournamentApi(i18nKey), code } so the client can
    // offer the break-glass confirmation instead of a generic failure toast.
    const titleChanged = isTitleChange(validated.title, existing.title);
    let fideModeRevoke = false;
    if (needsRatingTitleGate(roundCount, { titleChanged, ratingDelta, atStartDelta })) {
      const tournament = await db.tournament.findUnique({
        where: { id },
        select: { fideMode: true },
      });
      if (tournament) {
        fideModeRevoke = assertFideModeAllows(
          tournament,
          "RATING_TITLE_EDIT",
          (body as { breakGlass?: unknown }).breakGlass === true,
        );
      }
    }

    // The Zod schema in src/lib/validations/player.ts doesn't include
    // ratingNationalAtStart / ratingInternationalAtStart. The only path that
    // writes atStart here is `atStartSync` above, gated by the freeze policy
    // (only initializes when current atStart is NULL or 0).
    const player = await db.$transaction(async (tx) => {
      // A WAM player the schedule paired keeps their group (altbach-day
      // FINDING-28, src/lib/wam/group-change.ts); throws, nothing written.
      if (validated.group !== undefined) {
        const groupBlock = await findWamGroupChangeBlock(
          tx,
          id,
          { id: playerId, name: existing.name, group: existing.group },
          validated.group,
        );
        if (groupBlock) blocked(groupBlock, id);
      }
      const updated = await tx.player.update({
        where: { id: playerId, tournamentId: id },
        data: {
          ...validated,
          ...remarkData(validated),
          ...atStartSync,
          birthDate: normalizeBirthDate(validated.birthDate),
        },
        select: { ...PLAYER_AUDIT_FIELDS, id: true, tournamentId: true, startingRank: true },
      });
      // The break-glass revoke after the player row (global lock order,
      // src/lib/rounds/lock.ts: Player rows before the Tournament row) — a
      // player deletion or a restore holds the player and then takes the
      // Tournament row.
      if (fideModeRevoke) {
        await revokeFideMode(tx, id, userActor(authResult.session), "RATING_TITLE_EDIT");
      }

      // Always record a PLAYER_UPDATED event with the field-level diff so the
      // audit log captures every edit, regardless of timing.
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "PLAYER_UPDATED",
          entity: { type: "player", id: playerId },
          before: existing as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
        tx,
      );

      // Additionally emit RATING_UPDATED_MANUALLY for the rating-after-rounds
      // case (isManualRatingUpdate), a separate signal.
      if (isManualRatingUpdate(roundCount, ratingDelta, atStartDelta)) {
        await logAudit(
          {
            tournamentId: id,
            actorUserId: authResult.session.user.id,
            type: "RATING_UPDATED_MANUALLY",
            payload: {
              playerId,
              fields: ratingDelta,
              ...(refreezeAtStart
                ? { refreezeAtStart: true, atStart: atStartDelta }
                : {}),
            },
          },
          tx,
        );
      }

      return updated;
    });

    return NextResponse.json(player);
  },
);

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/players/[playerId]",
  { ns: "common", onError: playerNotFoundOnP2025 },
  async (request, { id, playerId }) => {
    const tc = await getTranslations("common");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    // JSON.parse("null") is valid JSON, so request.json() can resolve to null
    // (and to primitives like 5 or "x", on which the `in` operator throws).
    // Coalesce every non-object body to {} so the existing empty-data check
    // answers with 400 validationFailed instead of a TypeError → 500.
    const raw = await request.json().catch(() => null);
    const body = validate(
      playerPatchSchema,
      raw !== null && typeof raw === "object" ? raw : {},
      { ns: "common", key: "validationFailed" },
    );

    // Swiss subgroup assignment (0-or-1 group per player; null = unassign).
    // A non-null id must reference a subgroup of THIS tournament — a foreign
    // id would silently attach the player to another tournament's group.
    if (typeof body.subgroupId === "string") {
      const subgroup = await db.subgroup.findUnique({
        where: { id: body.subgroupId, tournamentId: id },
        select: { id: true },
      });
      if (!subgroup) {
        return NextResponse.json({ error: tApi("subgroupNotFound") }, { status: 404 });
      }
    }
    // Update data from the allowed fields only.
    const data = buildPlayerPatchData(body);

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: tc("validationFailed") }, { status: 400 });
    }

    // Reinstating a row a move withdrew while the person is active in another
    // tournament of the event would enter them twice: the explained,
    // acknowledgeable PLAYER_ACTIVE_ELSEWHERE (docs/plans/arbiter-flexibility.md,
    // Phase 4), backed up first when accepted. Judged again under the
    // player's row lock below (a move committed meanwhile).
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
    let reinstating = false;
    if (body.active === true) {
      const current = await db.player.findUnique({
        where: { id: playerId, tournamentId: id },
        select: { active: true },
      });
      reinstating = current?.active === false;
    }
    if (reinstating) {
      const elsewhere = [...(await loadActiveElsewhere(db, id, { playerIds: [playerId] })).values()];
      if (elsewhere.length > 0) {
        const block = activeElsewhereBlock(elsewhere);
        if (!isAcknowledged(block, acks)) blocked(block, id);
        await createAutoBackup(id, "BLOCK_OVERRIDE");
      }
    }

    let reinstated = false;
    const player = await db.$transaction(async (tx) => {
      let overridden: ActiveElsewhere[] = [];
      if (reinstating) {
        await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ${playerId} FOR UPDATE`;
      }
      const before = await tx.player.findUnique({
        where: { id: playerId, tournamentId: id },
        select: { active: true, group: true, subgroupId: true, name: true },
      });
      // A WAM player the schedule paired keeps their group (altbach-day
      // FINDING-28, src/lib/wam/group-change.ts); throws, nothing written.
      if (before && "group" in data) {
        const groupBlock = await findWamGroupChangeBlock(
          tx,
          id,
          { id: playerId, name: before.name, group: before.group },
          data.group as string | null,
        );
        if (groupBlock) blocked(groupBlock, id);
      }
      if (reinstating && before?.active === false) {
        overridden = [...(await loadActiveElsewhere(tx, id, { playerIds: [playerId] })).values()];
        if (overridden.length > 0) {
          const block = activeElsewhereBlock(overridden);
          if (!isAcknowledged(block, acks)) blocked(block, id);
        }
      }
      const updated = await tx.player.update({
        where: { id: playerId, tournamentId: id },
        data,
      });
      // The withdraw / reinstate, then a group / subgroup change: each that
      // the PATCH wrote is audited (playerPatchAudit).
      const audits = before ? playerPatchAudit(data, before) : [];
      // A reinstatement meets a round generation at the Tournament row (last,
      // after the Player row: src/lib/rounds/lock.ts; before the audit
      // entries, whose inserts take its key share). A generation holding it
      // — past its re-check of the withdrawn players, not committed — is
      // waited for, so the notice read below sees its round; one that comes
      // second re-reads the withdrawn players under that lock and refuses
      // (409 entrantsChangedDuringGeneration). Without it, a reinstatement
      // committed in that window read no open round: left out of the round,
      // and no notice (altbach-day 09-concurrency, FINDING-13).
      if (before && audits.some((a) => a.kind === "status" && a.active)) await lockTournamentRow(tx, id);
      for (const audit of audits) {
        if (!before) break; // narrows `before`: no audits without it
        if (audit.kind === "status") {
          reinstated = audit.active;
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: audit.type,
              entity: { type: "player", id: playerId },
              before: { active: before.active },
              after: { active: audit.active },
              meta: { name: before.name },
            },
            tx,
          );
          if (overridden.length > 0) {
            await logAudit(
              {
                tournamentId: id,
                actor: userActor(authResult.session),
                type: "BLOCK_OVERRIDDEN",
                entity: { type: "player", id: playerId },
                meta: {
                  block: "PLAYER_ACTIVE_ELSEWHERE",
                  action: "reinstatePlayer",
                  playerIds: [playerId],
                  tournamentIds: overridden.map((o) => o.tournamentId),
                },
              },
              tx,
            );
          }
        } else {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: "PLAYER_UPDATED",
              entity: { type: "player", id: playerId },
              before: audit.before,
              after: audit.after,
            },
            tx,
          );
        }
      }
      return updated;
    });
    // Before the start a withdrawn player frees a place.
    if (body.active === false) await fillFreedPlaces(id);

    // Reinstated while a Swiss round is paired: the round was paired without
    // them. The answer says so (REINSTATED_OPEN_ROUND), as an add does for a
    // late entrant (Altbach FINDING-13).
    if (reinstated) {
      const notice = await noticePayload(await loadReinstatedNotice(id, playerId), id);
      return NextResponse.json({ ...player, notice });
    }
    return NextResponse.json(player);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/players/[playerId]",
  { ns: "common", onError: playerNotFoundOnP2025 },
  async (_request, { id, playerId }) => {
    const authResult = authed(await requireTournamentAccess(id));

    // Check-and-delete in the global lock order (src/lib/rounds/
    // player-deletion.ts): the rounds, the player row FOR UPDATE, the
    // Tournament row, then the guard as new statements. A round generated
    // while this waited for a lock answers in the guard (it paired the
    // player) or, when it is not among the locked rounds, re-runs the
    // transaction so its rows are locked first.
    //
    // Games live in Pairing (individual) and BoardPairing (team); both
    // cascade on delete, so a player with any game is refused: the explained
    // DELETE_PLAYER_WITH_GAMES block (class ii) offers withdrawing instead
    // (docs/plans/arbiter-flexibility.md, Phase 4); thrown inside the
    // transaction, nothing is written. A late entrant without games stays
    // deletable after the start.
    let outcome: "deleted" | "retry" = "retry";
    for (let attempt = 1; outcome === "retry"; attempt++) {
      outcome = await db.$transaction(async (tx) => {
        const lock = await lockForPlayerDeletion(tx, id, playerId);
        if (lock.playerIds.length === 0) {
          const tApi = await getTranslations("tournamentApi");
          exit(NextResponse.json({ error: tApi("playerNotFound") }, { status: 404 }));
        }
        if (lock.roundsChanged && attempt < PLAYER_DELETION_ATTEMPTS) return "retry" as const;

        // Games only (loadPlayerGames); a player with any is refused
        // (deletePlayerWithGamesBlock).
        const { games, boardGames } = await loadPlayerGames(tx, playerId);

        const row = await tx.player.findUnique({
          where: { id: playerId, tournamentId: id },
          select: {
            name: true,
            startingRank: true,
            ratingNational: true,
            ratingInternational: true,
            tournament: { select: { type: true, leagueLineups: true } },
          },
        });
        const { tournament: division, ...before } = row ?? { tournament: null };

        const gamesBlock = deletePlayerWithGamesBlock({ name: row?.name ?? playerId, games, boardGames });
        // Throws: nothing in this transaction is written.
        if (gamesBlock) blocked(gamesBlock, id);
        // Team leagues (Phase 4 review finding m5): a player a lineup names
        // (a one-sided lineup has no board yet) is refused too — the other
        // side's lineup would build a board for a deleted player.
        if (division && isLineupDivision(division)) {
          const lineupBlock = deletePlayerInLineupBlock(row?.name ?? playerId, await lineupRoundsNaming(tx, id, playerId));
          if (lineupBlock) blocked(lineupBlock, id);
        }

        await tx.player.delete({
          where: { id: playerId, tournamentId: id },
        });

        if (row) {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: "PLAYER_REMOVED",
              entity: { type: "player", id: playerId },
              before,
            },
            tx,
          );
        }
        return "deleted" as const;
      });
    }

    await deleteSheetsOf(id, [playerId]);
    await fillFreedPlaces(id);
    return NextResponse.json({ success: true });
  },
);
