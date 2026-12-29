import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { movePlayersSchema } from "@/lib/validations/player";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { authed, blocked, exit, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { ackSearchParams, acknowledgedBlocks, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import { alreadyInTargetBlock, loadActiveInTarget } from "@/lib/event/active-elsewhere";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import {
  assertMovable,
  MOVE_REFUSALS,
  moveGroupIssue,
  openGameBlock,
  phaseBlock,
  phaseChangeBlockCode,
  planPlayerMove,
  reactivationsOf,
} from "@/lib/player-move";
import { findMoveReactivations, loadMoveSides, openGames } from "@/lib/player-move/load";
import {
  applyPlayerMove,
  lockMovePlayers,
  lockMoveRounds,
  lockMoveTournaments,
  settlePlayerMove,
} from "@/lib/player-move/apply";
import { moveDestCompletedBlock } from "@/lib/late-entry/completed";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/players/move",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id: sourceId }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    // Parse + validate the body first so a malformed request fails fast with a
    // 400 before any DB work or the (two) access checks below.
    const body = await parseBody(request, movePlayersSchema, { ns: "common", key: "validationFailed" });
    const { destinationTournamentId, playerIds, missedRounds = [], group } = body;
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });

    // Both tournaments must be writable by the caller. Source first (it owns
    // the `[id]` route), then destination — return whichever guard fails
    // (yields 401/403/404 as appropriate).
    const sourceAuth = authed(await requireTournamentAccess(sourceId));
    authed(await requireTournamentAccess(destinationTournamentId));
    const { session } = sourceAuth;

    // Both tournaments, their started-round counts, the movers in the source.
    const [source, destination, sourceStarted, destStarted, sourcePlayers] = await loadMoveSides(
      sourceId,
      destinationTournamentId,
      playerIds,
    );

    if (!source || !destination) {
      return NextResponse.json({ error: tE("notFound") }, { status: 404 });
    }

    const check = assertMovable({
      source: { id: source.id, eventId: source.eventId, startedRoundCount: sourceStarted },
      destination: { id: destination.id, eventId: destination.eventId, startedRoundCount: destStarted },
      requestedPlayerIds: playerIds,
      sourcePlayerIds: sourcePlayers.map((p) => p.id),
    });
    if (!check.ok) {
      const { status, key } = MOVE_REFUSALS[check.reason];
      return NextResponse.json({ error: tE(key) }, { status });
    }

    // A group is a WAM's (F-A5): anywhere else it would be a stray value.
    const groupIssue = moveGroupIssue(group, destination.type);
    if (groupIssue) {
      const tc = await getTranslations("common");
      return NextResponse.json({ error: tc("validationFailed"), details: [groupIssue] }, { status: 400 });
    }
    // The rows entering a WAM join the chosen group; without one they have none.
    const groupData = group !== undefined ? { group } : {};

    // A finished target: a participant entered now would change its final
    // standings, prize list and rating report after the fact. Not acceptable —
    // reopen the target first (decided again under its Tournament row below).
    if (destination.status === "COMPLETED") blocked(moveDestCompletedBlock(destination), sourceId);

    // Assign destination ranks in a stable order: source players ordered by
    // their current startingRank ascending, appended after the destination's
    // existing seed (base = current max rank in destination, or 0).
    const ordered = [...sourcePlayers].sort((a, b) => a.startingRank - b.startingRank);
    const movedIds = ordered.map((p) => p.id);
    const names = { source: source.name, target: destination.name };

    const plan = planPlayerMove({ sourceStarted: sourceStarted > 0, destStarted: destStarted > 0 });

    // Moving back: the withdrawn rows the target still holds for these
    // people (B → A after A → B) — the recorded move link first. Whenever a
    // side started: with the source started the row there stays withdrawn
    // (withdraw-and-copy), with only the target started the source row is
    // deleted (re-point) — either way the target keeps one row per person.
    const reactivate =
      plan.phase !== "before-start"
        ? await findMoveReactivations(sourceId, destinationTournamentId, ordered)
        : new Map<string, string>();

    const reactivations = reactivationsOf(ordered, reactivate);
    const back = {
      returning: reactivations.length
        ? tApi("playerMovedBack", {
            names: reactivations.map((r) => r.name).join(", "),
            target: destination.name,
          })
        : "",
      reactivations,
    };

    // The target as a late entrant: missed rounds (bye rows), FIDE mode, notice.
    // One set for every mover, as the dialog sends it (every completed round):
    // a reactivated row keeps the rounds it has a game or a bye in and gets
    // the missed rounds only where it has nothing (`onlyEmptyRounds` below),
    // so its games are no refusal here.
    const lateEntry = plan.lateEntryInTarget ? await loadLateEntryContext(destinationTournamentId, "player") : null;
    const decision = await requireLateEntryOk(
      lateEntry
        ? decideLateEntry({ ctx: lateEntry, missedRounds, acks })
        : missedRounds.length > 0
          ? { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } }
          : { kind: "ok", fideRevoke: false, notice: null },
      destinationTournamentId,
    );

    // A game of a moved player without a result in the source's open round:
    // not overridable — enter a result (a forfeit) or edit the pairing first.
    const blocks: BlockInstance[] = [];
    if (plan.mode === "withdraw-and-copy") {
      // A repeated move (a double click, a retry after a slow answer): the
      // source row is withdrawn already and the person plays in the target.
      // Not acceptable — a second row of one person (Altbach FINDING-20).
      const inTarget = await loadActiveInTarget(db, {
        sourceTournamentId: sourceId,
        targetTournamentId: destinationTournamentId,
        playerIds: movedIds,
      });
      if (inTarget.size > 0) blocks.push(alreadyInTargetBlock([...inTarget.values()]));
      const open = await openGames(db, sourceId, movedIds);
      if (open.players.length > 0) blocks.push(openGameBlock(open, ordered, source.name));
    }
    blocks.push(...plan.blocks.map((code) => phaseBlock(code, names, back)));
    const answer = pickBlockToAnswer(blocks, acks);
    if (answer) blocked(answer, sourceId);
    const accepted = acknowledgedBlocks(blocks, acks);

    // After a start, both tournaments are backed up first.
    if (plan.blocks.length > 0) {
      await createAutoBackup(sourceId, "PLAYER_MOVE");
      await createAutoBackup(destinationTournamentId, "PLAYER_MOVE");
    }

    const result = await db.$transaction(async (tx) => {
      // The rounds of both tournaments first (id order), the phase decided
      // again under them: a round paired meanwhile asks for the
      // acknowledgement it now needs (lockMoveRounds).
      const lockedPlan = await lockMoveRounds(tx, sourceId, destinationTournamentId);
      const unaccepted = lockedPlan.blocks.find((code) => !acks.has(code));
      if (unaccepted) blocked(phaseBlock(unaccepted, names, back), sourceId);

      // Then the Player rows of both tournaments (lockMovePlayers). A moved
      // player deleted (or moved away) since the read above answers the
      // pre-check's 404, not a P2025 500.
      if (!(await lockMovePlayers(tx, sourceId, destinationTournamentId, movedIds))) {
        const { status, key } = MOVE_REFUSALS.PLAYER_NOT_IN_SOURCE;
        exit(NextResponse.json({ error: tE(key) }, { status }));
      }
      // The same move sent twice at once: the second one waited for these
      // locks and now finds the source rows withdrawn by the first, the person
      // active in the target — refused, nothing written (FINDING-20).
      if (lockedPlan.mode === "withdraw-and-copy") {
        const inTarget = await loadActiveInTarget(tx, {
          sourceTournamentId: sourceId,
          targetTournamentId: destinationTournamentId,
          playerIds: movedIds,
        });
        if (inTarget.size > 0) blocked(alreadyInTargetBlock([...inTarget.values()]), sourceId);
      }

      // The writes of the locked plan: re-point / move back / withdraw-and-copy.
      const { moves, ranked } = await applyPlayerMove(tx, {
        sourceId,
        destinationTournamentId,
        lockedPlan,
        ordered,
        movedIds,
        reactivate,
        groupData,
        missedRounds,
        withdrawnReason: tApi("playerMovedReason", { name: destination.name }),
      });

      // The Tournament rows last; a round of either side paired since the
      // phase was decided refuses and rolls back (lockMoveTournaments).
      const recheck = await lockMoveTournaments(tx, sourceId, destinationTournamentId);
      const code = phaseChangeBlockCode(recheck, lockedPlan);
      if (code) blocked(phaseBlock(code, names, back), sourceId);
      if (lockedPlan.mode === "withdraw-and-copy") {
        const open = await openGames(tx, sourceId, movedIds);
        if (open.players.length > 0) blocked(openGameBlock(open, ordered, source.name), sourceId);
      }
      // The target finished meanwhile (its last round completed): read under
      // its row, refused and rolled back (FINDING-21).
      const target = await tx.tournament.findUnique({
        where: { id: destinationTournamentId },
        select: { status: true },
      });
      if (target?.status === "COMPLETED") blocked(moveDestCompletedBlock(destination), sourceId);
      // The final starting ranks under the target's Tournament row; a
      // re-pointed RR host leaves the source's host ref (settlePlayerMove).
      await settlePlayerMove(tx, { sourceId, destinationTournamentId, lockedPlan, ranked, movedIds, source });

      // Dual audit log: one row on each tournament so both audit trails
      // record the move (mirrors copy/route.ts). `moves` is the move link a
      // later move back reads.
      const meta = {
        fromTournamentId: sourceId,
        toTournamentId: destinationTournamentId,
        playerIds: movedIds,
        count: movedIds.length,
        phase: lockedPlan.phase,
        moves,
      };
      for (const t of [sourceId, destinationTournamentId]) {
        await logAudit(
          {
            tournamentId: t,
            actor: userActor(session),
            type: "PLAYER_MOVED",
            entity: { type: "tournament", id: t },
            meta,
          },
          tx,
        );
      }
      for (const block of accepted) {
        await logAudit(
          {
            tournamentId: sourceId,
            actor: userActor(session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "tournament", id: sourceId },
            meta: { block: block.code, action: "movePlayers", toTournamentId: destinationTournamentId, playerIds: movedIds },
          },
          tx,
        );
      }
      return { phase: lockedPlan.phase, moves };
    }, TOURNAMENT_WRITE_TX);

    const notice = await noticePayload(decision.notice, destinationTournamentId);
    return NextResponse.json(
      { count: movedIds.length, phase: result.phase, moves: result.moves, ...(notice ? { notice } : {}) },
      { status: 200 },
    );
  },
);
