import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { bulkPlayersSchema, remarkData } from "@/lib/validations/player";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { authed, parseBody, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { revokeFideMode } from "@/lib/fide-mode";
import { insertLateEntryByes, lockMissedRounds } from "@/lib/late-entry/apply";
import { nextStartingRank } from "@/lib/starting-rank";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/players/bulk",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));

    await createAutoBackup(id, "BULK_PLAYER_IMPORT");

    const body = await parseBody(request, bulkPlayersSchema, {
      ns: "common",
      key: "validationFailed",
    });
    const { players, missedRounds = [] } = body;

    // Late entry (docs/plans/arbiter-flexibility.md, Phase 4): every imported
    // player gets the same missed rounds as bye rows; the notice of a fixed
    // schedule; FIDE mode allows zero or the requested-bye value.
    const started = await db.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
    const lateEntry = started > 0 ? await loadLateEntryContext(id, "player") : null;
    const decision = await requireLateEntryOk(
      lateEntry
        ? decideLateEntry({ ctx: lateEntry, missedRounds, acks: parseAcknowledgements({ searchParams: ackSearchParams(request), body }) })
        : missedRounds.length > 0
          ? { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } }
          : { kind: "ok", fideRevoke: false, notice: null },
      id,
    );

    // Insert all in a single transaction (aggregate + createMany together to avoid race).
    // Late entries (after R1) get the rating snapshot taken at insert.
    // See docs/plans/freeze-rating-at-tournament-start.md.
    const result = await db.$transaction(async (tx) => {
      // The missed rounds first (global lock order: Round rows before the new
      // entrant's row, which holds the Tournament row's key share).
      await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
      // Under the Tournament row: an add or import at the same moment takes
      // its turn, no rank twice (FINDING-11).
      const startRank = await nextStartingRank(tx, id, players.length);

      // PENDING rounds are placeholders from import / restore — exclude.
      const roundsExist = await tx.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });

      const data = players.map((p, i) => ({
        ...p,
        ...remarkData(p),
        ...(roundsExist > 0
          ? {
              ratingNationalAtStart: p.ratingNational,
              ratingInternationalAtStart: p.ratingInternational,
            }
          : {}),
        birthDate: p.birthDate ? new Date(p.birthDate) : null,
        startingRank: startRank + i,
        tournamentId: id,
      }));

      const created = await tx.player.createMany({ data });
      let changes = 0;
      if (missedRounds.length > 0) {
        const newPlayers = await tx.player.findMany({
          where: { tournamentId: id, startingRank: { gte: startRank } },
          orderBy: { startingRank: "asc" },
          select: { id: true },
        });
        // Rounds locked inside the writer (each call locks the same rounds, in order).
        for (const p of newPlayers) {
          changes += (await insertLateEntryByes(tx, { tournamentId: id, playerId: p.id, missedRounds })).length;
        }
      }
      if (decision.fideRevoke) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "tournament", id },
            meta: { block: "LATE_ENTRY_FIDE_BYE", action: "bulkImport" },
          },
          tx,
        );
        await revokeFideMode(tx, id, userActor(authResult.session), "LATE_ENTRY_BYE");
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "PLAYER_ADDED",
          entity: { type: "tournament", id },
          meta: {
            bulk: true,
            count: created.count,
            startingRank: startRank,
            names: players.slice(0, 10).map((p) => p.name),
            ...(missedRounds.length > 0 ? { lateEntry: true, missedRounds, byeRows: changes } : {}),
          },
        },
        tx,
      );
      return created;
    }, ROUND_WRITE_TX);

    const notice = await noticePayload(decision.notice, id);
    return NextResponse.json(
      { imported: result.count, ...(lateEntry ? { missedRounds, notice } : {}) },
      { status: 201 },
    );
  },
);
