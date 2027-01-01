import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, parseRoundNumber, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { moveToBoard } from "@/lib/pairing/boards";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { loadRoundBeside } from "@/lib/knockout/load-round-beside";
import { lockRound, lockRounds } from "@/lib/rounds/lock";
import { loadRound } from "@/lib/rounds/load-round";
import { isTeamSystem } from "@/lib/tournament-types";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { moveBoardSchema } from "@/lib/validations/pairing";

/** Added to the slots of the other bracket's round, so that no two matches share one. */
const OTHER_ROUND = 100_000;

type Params = { id: string; roundNumber: string };

/**
 * PATCH — put one table of an individual round on another board
 * (docs/plans/knockout-live-tree.md). A knockout match moves with all its
 * games, its tiebreak games included. When the board is taken, the two tables
 * change places, so no board is ever given twice in a round. Neither players,
 * colours nor results change, hence no backup and no FIDE-mode lock; a
 * completed round stays as it is.
 */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings/board",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);
    const { pairingId, boardNumber } = await parseBody(request, moveBoardSchema, { ns: "common", key: "validationFailed" });

    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      select: {
        id: true,
        tournamentId: true,
        stageId: true,
        koBracketType: true,
        koRoundIndex: true,
        koTiebreakStage: true,
        tournament: { select: { type: true, koBracketFormat: true, koAllStartUpper: true } },
      },
    });
    if (!round) return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    if (isTeamSystem(round.tournament.type)) {
      return NextResponse.json({ error: tApi("pairingsIndividualTournamentOnly") }, { status: 400 });
    }

    // Double elimination: the other bracket's round shares the boards, while it is played.
    const found = await loadRoundBeside(db, round);
    const beside = found && found.status !== "COMPLETED" ? found : null;
    const pushBefore = await snapshotRoundPush(round.id);
    const besideBefore = beside && (await snapshotRoundPush(beside.id));
    const swapped = await db.$transaction(async (tx) => {
      if (beside) await lockRounds(tx, [round.id, beside.id]);
      const status = await lockRound(tx, round.id);
      if (status === null) exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      if (status === "COMPLETED") exit(NextResponse.json({ error: tApi("roundAlreadyCompleted") }, { status: 400 }));
      const games = await tx.pairing.findMany({
        where: { roundId: { in: beside ? [round.id, beside.id] : [round.id] } },
        select: { id: true, roundId: true, boardNumber: true, koBracketSlot: true },
      });
      if (!games.some((g) => g.id === pairingId && g.roundId === round.id)) {
        exit(NextResponse.json({ error: tApi("pairingNotInRound", { pairingId }) }, { status: 400 }));
      }
      // A slot means a match within its own round only.
      const rows = games.map((g) => ({ ...g, koBracketSlot: g.koBracketSlot === null ? null : g.koBracketSlot + (g.roundId === round.id ? 0 : OTHER_ROUND) }));
      const move = moveToBoard(rows, pairingId, boardNumber);
      if (!move) exit(NextResponse.json({ error: tApi("pairingNotInRound", { pairingId }) }, { status: 400 }));
      for (const c of move.changes) {
        await tx.pairing.update({ where: { id: c.id }, data: { boardNumber: c.boardNumber } });
      }
      // A match's tiebreak games are played at its board too.
      for (const own of [{ id: round.id, roundNumber }, ...(beside ? [beside] : [])]) {
      const boardOfSlot = new Map(
        move.changes.flatMap((c) => {
          const game = games.find((g) => g.id === c.id);
          return game?.roundId !== own.id || game.koBracketSlot === null ? [] : [[game.koBracketSlot, c.boardNumber] as const];
        }),
      );
      for (let parent = own.roundNumber; boardOfSlot.size > 0; ) {
        const child = await tx.round.findFirst({
          where: { tournamentId: id, koParentRoundNumber: parent, koTiebreakStage: { not: null } },
          select: { id: true, roundNumber: true },
        });
        if (!child) break;
        await lockRound(tx, child.id);
        for (const [slot, board] of boardOfSlot) {
          await tx.pairing.updateMany({ where: { roundId: child.id, koBracketSlot: slot }, data: { boardNumber: board } });
        }
        parent = child.roundNumber;
      }
      }
      if (move.changes.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "PAIRING_EDITED_MANUALLY",
            entity: { type: "round", id: String(roundNumber) },
            meta: { roundNumber, action: "BOARD_CHANGE", pairingId, boardNumber, swapped: move.swapped, changes: move.changes },
          },
          tx,
        );
      }
      return move.swapped;
    }, ROUND_WRITE_TX);
    fireRoundChanged(pushBefore, round.id);
    if (beside && besideBefore) fireRoundChanged(besideBefore, beside.id);

    return NextResponse.json({ round: await loadRound(id, roundNumber, { teamMatches: false }), swapped });
  },
);
