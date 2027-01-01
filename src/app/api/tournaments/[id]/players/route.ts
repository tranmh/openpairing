import { deleteSheetsOf } from "@/lib/score-sheets/store";
import { isTeamSystem } from "@/lib/tournament-types";
import { NextResponse } from "next/server";
import { deletePlayerInLineupBlock, lineupRoundsNaming } from "@/lib/league/lineup-delete";
import { db } from "@/lib/db";
import { playerCreateSchema, normalizeBirthDate, remarkData } from "@/lib/validations/player";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { createAutoBackup } from "@/lib/backup";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { revokeFideMode } from "@/lib/fide-mode";
import { insertLateEntryByes, lockMissedRounds } from "@/lib/late-entry/apply";
import { getTranslations } from "next-intl/server";
import { fixedBoardOwner } from "@/lib/player-fixed-board";
import { nextStartingRank } from "@/lib/starting-rank";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { countPlayerGames, lockForPlayerDeletion, PLAYER_DELETION_ATTEMPTS } from "@/lib/rounds/player-deletion";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { playerRowsForAccess } from "@/lib/player-read-only";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/players",
  { ns: "common" },
  async (_request, { id }) => {
    const authResult = authed(await requireTournamentReadAccess(id));

    const players = await db.player.findMany({
      where: { tournamentId: id },
      orderBy: { startingRank: "asc" },
    });

    // Foreign arbiters (READ_ONLY) may view the player list but not its
    // secrets (email, registeredBy, claimCode, staffRemark): one list for
    // every read-tier surface, `@/lib/player-read-only` (BUG-013).
    return NextResponse.json(playerRowsForAccess(players, authResult.access));
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/players",
  { ns: "common" },
  async (_request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));

    // Check-and-delete in the global lock order (src/lib/rounds/
    // player-deletion.ts), mirroring the single-player DELETE: once any game
    // (Pairing or, in team tournaments, BoardPairing) references a player in
    // this tournament, mass deletion is refused — the pairing engine,
    // standings and exports all key off stable player rows. Deletion is
    // therefore a setup-phase (pre-round) action only: the explained
    // DELETE_ALL_PLAYERS_WITH_GAMES block (class ii) offers withdrawing
    // everyone instead (docs/plans/arbiter-flexibility.md, Phase 4); thrown
    // inside the transaction, nothing is written. A round generated while
    // this waited is seen by the guard (its games) or, when it is not among
    // the locked rounds, re-runs the transaction with it locked.
    let result: { count: number } | "retry" = "retry";
    for (let attempt = 1; result === "retry"; attempt++) {
      result = await db.$transaction(async (tx) => {
        const lock = await lockForPlayerDeletion(tx, id, null);
        if (lock.roundsChanged && attempt < PLAYER_DELETION_ATTEMPTS) return "retry" as const;
        if ((await countPlayerGames(tx, { tournamentId: id, playerId: null })) > 0) {
          blocked(
            {
              code: "DELETE_ALL_PLAYERS_WITH_GAMES",
              error: { ns: "tournamentApi", key: "cannotDeleteAllPlayersWithPairings" },
            },
            id,
          );
        }

        // Team leagues (Phase 4 review finding m5): a lineup naming players
        // (a one-sided lineup has no board yet) refuses the mass delete too.
        // Only a team type can hold lineups: an individual tournament reads none.
        if (lock.tournamentType !== null && isTeamSystem(lock.tournamentType)) {
          const lineupBlock = deletePlayerInLineupBlock(null, await lineupRoundsNaming(tx, id, null));
          if (lineupBlock) blocked(lineupBlock, id);
        }

        const deleted = await tx.player.deleteMany({
          where: { tournamentId: id },
        });

        if (deleted.count > 0) {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: "PLAYER_BULK_REMOVED",
              entity: { type: "tournament", id },
              meta: { count: deleted.count },
            },
            tx,
          );
        }
        return { count: deleted.count };
      }, TOURNAMENT_WRITE_TX);
    }

    if (result.count > 0) await deleteSheetsOf(id, "all");
    return NextResponse.json({ count: result.count });
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/players",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));

    // `refreezeAtStart` is an edit-only directive (see the PUT route), not a
    // Player column — strip it before spreading into Prisma data. So are the
    // late-entry fields (`missedRounds`, `acknowledge`, `breakGlass`).
    const body = await parseBody(request, playerCreateSchema, { ns: "common", key: "validationFailed" });
    const {
      refreezeAtStart: _refreezeAtStart,
      missedRounds = [],
      acknowledge: _acknowledge,
      breakGlass: _breakGlass,
      ...validated
    } = body;

    const boardOwner = await fixedBoardOwner(db, id, validated.boardNumberPair);
    if (boardOwner !== null) {
      const tApi = await getTranslations("tournamentApi");
      return NextResponse.json(
        { error: tApi("fixedBoardTaken", { board: validated.boardNumberPair!, name: boardOwner }) },
        { status: 400 },
      );
    }

    // Late entry: if R1 has already been generated, snapshot the player's
    // rating at insert so the seed in finished rounds stays stable. Pre-R1
    // entries leave atStart NULL — the snapshot is taken later when R1 fires.
    // PENDING rounds are placeholders (import / restore) and don't count.
    // See docs/plans/freeze-rating-at-tournament-start.md.
    const roundsExist = await db.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
    const snapshotFields = roundsExist > 0
      ? {
          ratingNationalAtStart: validated.ratingNational,
          ratingInternationalAtStart: validated.ratingInternational,
        }
      : {};

    // Late entry (docs/plans/arbiter-flexibility.md, Phase 4): the rounds the
    // entrant missed become bye rows (Swiss); a fixed schedule or bracket
    // answers a notice (added, not paired automatically); FIDE mode allows
    // zero or the requested-bye value (otherwise an explained block whose
    // acceptance revokes the mode).
    const lateEntry = roundsExist > 0 ? await loadLateEntryContext(id, "player") : null;
    const decision = lateEntry
      ? await requireLateEntryOk(
          decideLateEntry({ ctx: lateEntry, missedRounds, acks: parseAcknowledgements({ searchParams: ackSearchParams(request), body }) }),
          id,
        )
      : null;
    if (!lateEntry && missedRounds.length > 0) {
      await requireLateEntryOk(
        { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } },
        id,
      );
    }
    if (decision?.fideRevoke) await createAutoBackup(id, "BLOCK_OVERRIDE");

    const { player, changes } = await db.$transaction(async (tx) => {
      // The missed rounds first (global lock order: Round rows before the new
      // entrant's row, which holds the Tournament row's key share).
      await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
      // The next starting rank, read under the Tournament row: two adds at
      // the same moment get two ranks (FINDING-11).
      const nextRank = await nextStartingRank(tx, id);
      const created = await tx.player.create({
        data: {
          ...validated,
          ...remarkData(validated),
          ...snapshotFields,
          birthDate: normalizeBirthDate(validated.birthDate),
          startingRank: nextRank,
          tournamentId: id,
        },
      });
      const changes = await insertLateEntryByes(tx, { tournamentId: id, playerId: created.id, missedRounds });
      if (decision?.fideRevoke) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "player", id: created.id },
            meta: { block: "LATE_ENTRY_FIDE_BYE", action: "addPlayer" },
          },
          tx,
        );
        // The Tournament row (held since the rank) last (global lock order).
        await revokeFideMode(tx, id, userActor(authResult.session), "LATE_ENTRY_BYE");
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "PLAYER_ADDED",
          entity: { type: "player", id: created.id },
          after: {
            name: created.name,
            startingRank: created.startingRank,
            ratingNational: created.ratingNational,
            ratingInternational: created.ratingInternational,
            club: created.club,
            klassenstufe: created.klassenstufe,
            active: created.active,
          },
          ...(changes.length > 0 ? { meta: { lateEntry: true, missedRounds: changes } } : {}),
        },
        tx,
      );
      return { player: created, changes };
    });

    const notice = await noticePayload(decision?.notice ?? null, id);
    return NextResponse.json(
      { ...player, ...(lateEntry ? { missedRounds: changes, notice } : {}) },
      { status: 201 },
    );
  },
);
