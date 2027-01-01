import { stampOwnSections } from "@/lib/match-format/stamp";
import { KO_GAMES_SELECT, koGamesOfRound } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { batchPairingMutationSchema } from "@/lib/validations/pairing";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import { lockRound, lockTournamentPlayers, lockTournamentRow } from "@/lib/rounds/lock";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import {
  loadChainHeadRows,
  loadRoundWithPairings,
  lockedGamesTouchedBlock,
  PAIRING_ONLINE_GAME,
  wamCrossGroupBlock,
} from "@/lib/pairing/manual-edit-reads";
import { activeElsewhereBlock, loadActiveElsewhere } from "@/lib/event/active-elsewhere";
import { isEditableKoBracketType } from "@/lib/knockout/manual-slots";
import { duplicateBoard } from "@/lib/pairing/boards";
import { applyPairingEdit } from "@/lib/pairing/manual-edit-apply";
import { getByeResult } from "@/lib/pairing/converter";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { allocatedByeResult } from "@/lib/encounter/pairing-input";
import {
  koSlotsAfterEdit,
  pairingEditStructuralError,
  simulateEdit,
  type EditableRow,
  type PairingEditStructuralError,
} from "@/lib/pairing/manual-edit";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import { isEditableStatus, roundNotPairedBlock } from "@/lib/pairing/locked-games";
import { loadRoundPairings, writeRoundStatus } from "@/lib/results/apply";
import { individualRoundStatusAfterEntry } from "@/lib/results/round-status";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { isBracketRound, loadStagePairingSystem } from "@/lib/results/round-system";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { authed, blocked, exit, parseRoundNumber, readJson, route, validate } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { fireNextRoundPaired } from "@/lib/push/next-round";

type Params = { id: string; roundNumber: string };

/** The 400 of a structural error of the edit (`pairingEditStructuralError`). */
function structuralErrorResponse(
  error: PairingEditStructuralError,
  tApi: Awaited<ReturnType<typeof getTranslations<"tournamentApi">>>,
): Response {
  return NextResponse.json({ error: tApi(error.code, error.params) }, { status: 400 });
}

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await db.round.findUnique({
      where: {
        tournamentId_roundNumber: { tournamentId: id, roundNumber },
      },
      include: { pairings: { include: PAIRING_ONLINE_GAME } },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    const tournament = await db.tournament.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        type: true,
        chess960: true,
        chess960Mode: true,
        chess960Sp: true,
        fideMode: true,
        ...KO_GAMES_SELECT,
        pointsForBye: true,
        wamGameForm: true,
        ...ENCOUNTER_SELECT,
        roundPhases: true,
      },
    });
    // The slot says which group a match belongs to; the editor would number it anew.
    if (round.koBracketType !== null && isGroupKnockout(tournament)) {
      return NextResponse.json({ error: tApi("manualRoundNotSupported") }, { status: 400 });
    }

    // The mirror of the team editor's teamPairingsTeamTournamentOnly: a team
    // round's games are boards of its team matches (team-pairings PATCH).
    if (isTeamSystem(tournament.type)) {
      return NextResponse.json({ error: tApi("pairingsIndividualTournamentOnly") }, { status: 400 });
    }
    // PAIRED, or IN_PROGRESS with the games that have a result left as they
    // are (checked below, again under the lock). PENDING / COMPLETED: the
    // explained ROUND_NOT_PAIRED, as in the team editor.
    if (!isEditableStatus(round.status)) blocked(roundNotPairedBlock(roundNumber, round.status), id);

    const body = await readJson(request);
    const { updates, deletions, additions } = validate(
      batchPairingMutationSchema,
      body,
      { ns: "common", key: "validationFailed" },
    );

    // Structural checks on the pairings as read now (a friendly early
    // answer); repeated on the pairings as locked inside the transaction.
    const mutation = { updates, deletions, additions };
    // A knockout bracket round keeps its slot fields consistent (Phase 2 of
    // docs/plans/arbiter-flexibility.md): see koSlotsFor below.
    const knockout = isEditableKoBracketType(round.koBracketType);
    const structuralError = pairingEditStructuralError(round.pairings, mutation, knockout);
    if (structuralError) return structuralErrorResponse(structuralError, tApi);
    // No board twice in a round (a knockout match's games share theirs). A
    // round that already has one twice is not judged by this edit.
    const boardClash = (rows: readonly EditableRow[]) => {
      const twice = duplicateBoard(simulateEdit(rows, mutation));
      return twice !== null && duplicateBoard(rows) === null
        ? NextResponse.json({ error: tApi("boardUsedTwice", { board: twice }) }, { status: 400 })
        : null;
    };
    const clash = boardClash(round.pairings);
    if (clash) return clash;
    // A game with an entered result is locked (explained, class ii).
    const lockedGamesBlock = await lockedGamesTouchedBlock(id, roundNumber, round.pairings, mutation);
    if (lockedGamesBlock) blocked(lockedGamesBlock, id);

    // Every player seated by the edit belongs to this tournament. A withdrawn
    // one is the explained, acknowledgeable PLAYER_WITHDRAWN block
    // (docs/plans/arbiter-flexibility.md, Phase 4): accepting reinstates them
    // (under the round lock below).
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
    let withdrawnIds: string[] = [];
    const mutatedPlayerIds = [
      ...updates.flatMap((u) => [u.whitePlayerId, ...(u.blackPlayerId ? [u.blackPlayerId] : [])]),
      ...additions.flatMap((a) => [a.whitePlayerId, ...(a.blackPlayerId ? [a.blackPlayerId] : [])]),
    ];
    if (mutatedPlayerIds.length > 0) {
      const uniqueMutatedPlayerIds = [...new Set(mutatedPlayerIds)];
      const activePlayers = await db.player.findMany({
        where: { id: { in: mutatedPlayerIds }, tournamentId: id },
        select: { id: true, active: true, name: true },
      });
      // A playerId that belongs to another tournament (or doesn't exist at
      // all) is simply absent from this tournament-scoped query — it must be
      // rejected explicitly, not just skipped, or a foreign player could be
      // written into this tournament's round.
      if (activePlayers.length !== uniqueMutatedPlayerIds.length) {
        return NextResponse.json(
          { error: tApi("playersNotInTournament") },
          { status: 400 }
        );
      }
      const inactivePlayers = activePlayers.filter((p) => !p.active);
      if (inactivePlayers.length > 0) {
        const names = inactivePlayers.map((p) => p.name).join(", ");
        const withdrawnBlock: BlockInstance = {
          code: "PLAYER_WITHDRAWN",
          error: { ns: "tournamentApi", key: "cannotAddWithdrawnPlayers", params: { names } },
          params: { names },
        };
        if (!isAcknowledged(withdrawnBlock, acks)) blocked(withdrawnBlock, id);
        withdrawnIds = inactivePlayers.map((p) => p.id);
        // A row a move withdrew while the person is active in another
        // tournament of the event: reinstating it would enter them twice —
        // asked separately (PLAYER_ACTIVE_ELSEWHERE), judged again under the
        // round lock below.
        const elsewhere = [...(await loadActiveElsewhere(db, id, { playerIds: withdrawnIds })).values()];
        if (elsewhere.length > 0) {
          const elsewhereBlock = activeElsewhereBlock(elsewhere);
          if (!isAcknowledged(elsewhereBlock, acks)) blocked(elsewhereBlock, id);
        }
      }
    }

    // Knockout: the slots every row has after the edit. A tiebreak sub-round's
    // games stay in their parent match's slot (the chain head's rows); a
    // layout advancement could not read is refused before anything is written.
    const parentRows = knockout && round.koTiebreakStage !== null
      ? await loadChainHeadRows(id, round.koParentRoundNumber)
      : null;
    const koSlotsFor = (rows: readonly EditableRow[]) => {
      if (!knockout) return null;
      const slots = koSlotsAfterEdit(rows, mutation, {
        gamesPerMatch: koGamesOfRound(tournament, round),
        parentRows,
      });
      if ("assignments" in slots) return slots.assignments;
      exit(NextResponse.json({ error: tApi(slots.error) }, { status: 400 }));
    };
    koSlotsFor(round.pairings);

    // WAM: the standings are kept per group, so a game across groups counts
    // nowhere. Explained; the arbiter may accept it (audited). Only a group
    // round: a knockout stage appended to the WAM (A9) keeps `type: "WAM"`,
    // and its bracket games cross the groups by design.
    const wamGroupRound =
      isSystem(tournament.type, "WAM") &&
      !isBracketRound({ ...round, stagePairingSystem: await loadStagePairingSystem(db, round) }, tournament.type);
    const crossGroup = wamGroupRound
      ? await wamCrossGroupBlock(id, simulateEdit(round.pairings, mutation))
      : null;
    if (crossGroup && !isAcknowledged(crossGroup, acks)) blocked(crossGroup, id);

    // FIDE Mode hard lock: manual pairing edits and manual byes override the
    // Dutch engine and are blocked while ACTIVE (C.04 governs pairings).
    // `breakGlass: true` irreversibly revokes the mode (inside the same
    // transaction as the edit) and proceeds. Throws 409 + FIDE_MODE_LOCKED
    // otherwise — route() answers it with the ApiError's status and code, so
    // the client can offer the break-glass confirmation.
    const fideModeRevoke = assertFideModeAllows(
      tournament,
      "MANUAL_PAIRING",
      (body as { breakGlass?: unknown }).breakGlass === true,
    );

    await createAutoBackup(id, "PAIRING_EDITED", roundNumber);
    const pushBefore = await snapshotRoundPush(round.id);

    let roundCompleted = false;
    await db.$transaction(async (tx) => {
      // Round lock first (global lock order, src/lib/rounds/lock.ts): this
      // transaction writes pairing rows and the Chess960 ROUND stamp below
      // then updates the round row; a result writer takes the round first
      // and a pairing row after. Under the lock the status check above is
      // repeated — the round may have been completed meanwhile (the same
      // ROUND_NOT_PAIRED; the block rolls back); a result entered meanwhile
      // is judged on the rows re-read below.
      const lockedStatus = await lockRound(tx, round.id);
      // Deleted while this waited: the pre-check's 404 — not P2025 / FK
      // errors, and no audit entry for a deletions-only edit of a round that
      // no longer exists.
      if (lockedStatus === null) {
        exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      }
      if (!isEditableStatus(lockedStatus)) blocked(roundNotPairedBlock(roundNumber, lockedStatus), id);
      // The round stays PAIRED through another manual edit, so the status
      // alone does not show it: re-read the pairings as they are under the
      // lock and run the structural checks again. A player the other edit
      // seated meanwhile answers duplicatePlayerInRound, a row it deleted
      // pairingNotInRound (instead of a P2025 500 on the update below).
      const lockedPairings = await tx.pairing.findMany({
        where: { roundId: round.id },
        include: PAIRING_ONLINE_GAME,
      });
      const lockedError = pairingEditStructuralError(lockedPairings, mutation, knockout);
      if (lockedError) exit(structuralErrorResponse(lockedError, tApi));
      const lockedClash = boardClash(lockedPairings);
      if (lockedClash) exit(lockedClash);
      // A result entered meanwhile locks its game: the block, rolled back.
      const lockedBlock = await lockedGamesTouchedBlock(id, roundNumber, lockedPairings, mutation, tx);
      if (lockedBlock) blocked(lockedBlock, id);
      const koSlots = koSlotsFor(lockedPairings);
      // PLAYER_WITHDRAWN accepted: reinstate the players still withdrawn as
      // they are now (another request may have reinstated one meanwhile).
      let reinstatedAny = false;
      if (withdrawnIds.length > 0) {
        // Several Player rows written one by one: every player of the
        // tournament in one statement first (global lock order,
        // src/lib/rounds/lock.ts; after the round, before the Tournament row).
        await lockTournamentPlayers(tx, id);
        const stillWithdrawn = (
          await tx.player.findMany({
            where: { id: { in: withdrawnIds }, tournamentId: id },
            select: { id: true, active: true, name: true },
          })
        ).filter((p) => !p.active);
        // A move committed meanwhile makes one of them active elsewhere.
        const elsewhere = [
          ...(await loadActiveElsewhere(tx, id, { playerIds: stillWithdrawn.map((p) => p.id) })).values(),
        ];
        if (elsewhere.length > 0) {
          const elsewhereBlock = activeElsewhereBlock(elsewhere);
          if (!isAcknowledged(elsewhereBlock, acks)) blocked(elsewhereBlock, id);
        }
        for (const p of stillWithdrawn) {
          await tx.player.update({
            where: { id: p.id, tournamentId: id },
            data: { active: true, withdrawnAt: null, withdrawnReason: null },
          });
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(session),
              type: "PLAYER_REINSTATED",
              entity: { type: "player", id: p.id },
              before: { active: false },
              after: { active: true },
              meta: { name: p.name },
            },
            tx,
          );
        }
        reinstatedAny = stillWithdrawn.length > 0;
        if (stillWithdrawn.length > 0) {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(session),
              type: "BLOCK_OVERRIDDEN",
              entity: { type: "round", id: String(roundNumber) },
              meta: {
                block: "PLAYER_WITHDRAWN",
                action: "editPairings",
                roundNumber,
                playerIds: stillWithdrawn.map((p) => p.id),
              },
            },
            tx,
          );
        }
        if (elsewhere.length > 0) {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(session),
              type: "BLOCK_OVERRIDDEN",
              entity: { type: "round", id: String(roundNumber) },
              meta: {
                block: "PLAYER_ACTIVE_ELSEWHERE",
                action: "editPairings",
                roundNumber,
                playerIds: elsewhere.map((e) => e.playerId),
                tournamentIds: elsewhere.map((e) => e.tournamentId),
              },
            },
            tx,
          );
        }
      }
      // The pairing rows: delete, update, add, knockout slot fix-ups.
      // A player left alone gets the tournament's pairing bye, as from the generators.
      await applyPairingEdit(tx, {
        roundId: round.id,
        mutation,
        lockedPairings,
        koSlots,
        byeResult: encounterConfigOfRound(tournament, round)
          ? allocatedByeResult(tournament)
          : getByeResult(tournament.pointsForBye),
      });
      // A match of several formats: the edited games get the section of their number.
      await stampOwnSections(tx, tournament, round, false);

      if (crossGroup) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "round", id: String(roundNumber) },
            meta: { block: "WAM_CROSS_GROUP_GAME", action: "editPairings", roundNumber, ...crossGroup.params },
          },
          tx,
        );
      }

      // GAME mode: freshly added pairings get a position; existing games
      // keep theirs (stamping only fills null SPs).
      await stampChess960Positions(tx, tournament, [round.id]);

      // The FIDE break-glass revoke writes the Tournament row: after the
      // pairing writes, which take the key share of the players they name
      // (global lock order, src/lib/rounds/lock.ts: Player rows before the
      // Tournament row). Its audit entry still precedes the edit's.
      if (fideModeRevoke) {
        await revokeFideMode(tx, id, userActor(session), "MANUAL_PAIRING");
      }
      // A reinstatement meets a round generation at the Tournament row, at
      // the same place (after the pairing writes): a generation in flight
      // either sees it under that lock and refuses (409
      // entrantsChangedDuringGeneration) or is waited for (FINDING-13).
      if (reinstatedAny) await lockTournamentRow(tx, id);

      // A round under way: the edit may have removed its last open game. The
      // round-status rule of result entry decides (never back to PAIRED; a
      // bracket round by its own system).
      if (lockedStatus === "IN_PROGRESS") {
        const status = individualRoundStatusAfterEntry(
          { ...round, stagePairingSystem: await loadStagePairingSystem(tx, round), status: lockedStatus },
          tournament,
          await loadRoundPairings(tx, round.id),
        );
        await writeRoundStatus(tx, round.id, status);
        roundCompleted = status === "COMPLETED";
      }

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "PAIRING_EDITED_MANUALLY",
          entity: { type: "round", id: String(roundNumber) },
          meta: {
            roundNumber,
            updatedCount: updates.length,
            deletedCount: deletions.length,
            addedCount: additions.length,
            updates: updates.map((u) => ({
              pairingId: u.pairingId,
              boardNumber: u.boardNumber,
              whitePlayerId: u.whitePlayerId,
              blackPlayerId: u.blackPlayerId,
            })),
          },
        },
        tx,
      );
    }, ROUND_WRITE_TX);
    fireRoundChanged(pushBefore, round.id);

    // The edit completed the final round: the tournament status follows.
    if (roundCompleted) await syncTournamentStatus(id);
    if (roundCompleted) fireNextRoundPaired(id, roundNumber);

    const updatedRound = await loadRoundWithPairings(id, roundNumber);
    return NextResponse.json(updatedRound);
  },
);
