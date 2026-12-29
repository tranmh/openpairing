import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { broadcastManualMatchSchema } from "@/lib/validations/broadcast";
import { lockRound } from "@/lib/rounds/lock";
import { authed, exit, parseBody, route } from "@/lib/api/route";

/**
 * Manual match: link an (usually UNMATCHED) game to a pairing or team board,
 * or clear the link (both ids null). The link set here wins over the
 * automatic matcher on subsequent ingests.
 */
type Params = { id: string; gameId: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/broadcast/games/[gameId]/match",
  { ns: "apiError" },
  async (request, { id, gameId }) => {
    const tE = await getTranslations("apiError");
    const { session } = authed(await requireTournamentAccess(id));

    const game = await db.broadcastGame.findFirst({
      where: { id: gameId, round: { tournamentId: id } },
      select: { id: true, roundId: true, resultTag: true, pairingId: true, boardPairingId: true },
    });
    if (!game) {
      return NextResponse.json({ error: tE("broadcastGameNotFound") }, { status: 404 });
    }

    const { pairingId, boardPairingId } = await parseBody(request, broadcastManualMatchSchema, {
      ns: "apiError",
      key: "validationFailed",
    });
    if (pairingId && boardPairingId) {
      return NextResponse.json({ error: tE("validationFailed") }, { status: 400 });
    }

    // The target must exist in the same round as the game.
    if (pairingId) {
      const pairing = await db.pairing.findFirst({
        where: { id: pairingId, roundId: game.roundId },
        select: { id: true },
      });
      if (!pairing) {
        return NextResponse.json({ error: tE("broadcastPairingNotFound") }, { status: 400 });
      }
      const taken = await db.broadcastGame.findFirst({
        where: { pairingId, id: { not: gameId } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: tE("broadcastPairingAlreadyLinked") }, { status: 409 });
      }
    }
    if (boardPairingId) {
      const boardPairing = await db.boardPairing.findFirst({
        where: { id: boardPairingId, teamPairing: { roundId: game.roundId } },
        select: { id: true },
      });
      if (!boardPairing) {
        return NextResponse.json({ error: tE("broadcastPairingNotFound") }, { status: 400 });
      }
      const taken = await db.broadcastGame.findFirst({
        where: { boardPairingId, id: { not: gameId } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: tE("broadcastPairingAlreadyLinked") }, { status: 409 });
      }
    }

    const linked = pairingId !== null || boardPairingId !== null;
    const updated = await db.$transaction(async (tx) => {
      // Round first, then the BroadcastGame row, then the Tournament row
      // (global lock order, src/lib/rounds/lock.ts): a break-glass colour
      // swap holds the round and the tournament row and then detaches these
      // rows. A round deleted meanwhile took the game with it: the
      // pre-check's 404.
      if ((await lockRound(tx, game.roundId)) === null) {
        exit(NextResponse.json({ error: tE("broadcastGameNotFound") }, { status: 404 }));
      }
      const row = await tx.broadcastGame.update({
        where: { id: gameId },
        data: {
          pairingId,
          boardPairingId,
          status: !linked ? "UNMATCHED" : game.resultTag ? "FINISHED" : "LIVE",
          lastError: null,
        },
        select: { id: true, status: true, pairingId: true, boardPairingId: true },
      });
      await tx.tournament.update({
        where: { id },
        data: { broadcastRevision: { increment: 1 } },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BROADCAST_GAME_MATCHED",
          entity: { type: "BroadcastGame", id: gameId },
          before: { pairingId: game.pairingId, boardPairingId: game.boardPairingId },
          after: { pairingId, boardPairingId },
        },
        tx,
      );
      return row;
    });

    return NextResponse.json(updated);
  },
);
