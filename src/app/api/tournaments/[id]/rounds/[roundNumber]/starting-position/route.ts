import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { startingPositionOverrideSchema } from "@/lib/validations/chess960";
import { fenToSp, spToFen, drawSp } from "@/lib/chess960";
import { lockRound } from "@/lib/rounds/lock";
import type { Prisma } from "@/generated/prisma/client";
import { authed, exit, parseBody, parseRoundNumber, route } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; roundNumber: string };

/**
 * Arbiter override for Chess960 starting positions. Body carries exactly
 * one of `sp` (Scharnagl number), `fen` (normalized to its SP before
 * persisting — storage never holds raw FEN) or `redraw: true`.
 *
 * Scope follows the tournament's chess960Mode:
 * - ROUND: round-scope body sets Round.chess960Sp
 * - TOURNAMENT: round-scope body sets Tournament.chess960Sp (convenience)
 * - GAME: body must carry pairingId/boardPairingId for sp/fen; a
 *   round-scope `redraw` redraws every non-bye game of the round.
 *
 * Every change is audited as CHESS960_POSITION_SET.
 */
export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/rounds/[roundNumber]/starting-position",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tc = await getTranslations("common");
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));

    const roundNumber = parseRoundNumber(roundNumberStr);

    const body = await parseBody(request, startingPositionOverrideSchema, {
      ns: "common",
      key: "validationFailed",
    });

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, chess960: true, chess960Mode: true, chess960Sp: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }
    if (!tournament.chess960) {
      return NextResponse.json(
        { error: tApi("chess960NotEnabled") },
        { status: 400 },
      );
    }

    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      select: { id: true, roundNumber: true, status: true, chess960Sp: true },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }
    if (round.status === "COMPLETED") {
      return NextResponse.json(
        { error: tApi("chess960RoundCompleted") },
        { status: 400 },
      );
    }

    // Resolve the explicit target SP (redraw draws per target later).
    let explicitSp: number | null = null;
    if (body.sp !== undefined) {
      explicitSp = body.sp;
    } else if (body.fen !== undefined) {
      explicitSp = fenToSp(body.fen);
      if (explicitSp === null) {
        return NextResponse.json(
          { error: tApi("chess960InvalidFen") },
          { status: 400 },
        );
      }
    }

    const mode = tournament.chess960Mode;
    const gameScoped = body.pairingId !== undefined || body.boardPairingId !== undefined;

    // Writes under the round (its games, its own row) run in one transaction
    // that takes the round row lock first (global lock order,
    // src/lib/rounds/lock.ts) and repeat the guards above on what they find
    // under it: a round completed meanwhile answers the same 400, a round
    // deleted meanwhile the same 404. The TOURNAMENT-mode write touches only
    // the Tournament row and stays a single statement.
    const underRoundLock = <T>(write: (tx: Prisma.TransactionClient) => Promise<T>) =>
      db.$transaction(async (tx) => {
        const lockedStatus = await lockRound(tx, round.id);
        if (lockedStatus === null) {
          exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
        }
        if (lockedStatus === "COMPLETED") {
          exit(NextResponse.json({ error: tApi("chess960RoundCompleted") }, { status: 400 }));
        }
        return write(tx);
      }, ROUND_WRITE_TX);
    const gameNotFound = () => NextResponse.json({ error: tc("notFound") }, { status: 404 });

    const audit = async (meta: Record<string, unknown>) => {
      await logAudit({
        tournamentId: id,
        actor: userActor(session),
        type: "CHESS960_POSITION_SET",
        entity: { type: "round", id: String(roundNumber) },
        meta: { roundNumber, mode, ...meta },
      });
    };

    if (gameScoped) {
      // Per-game override only exists in GAME mode.
      if (mode !== "GAME") {
        return NextResponse.json(
          { error: tApi("chess960ModeMismatch") },
          { status: 400 },
        );
      }
      const sp = explicitSp ?? drawSp();
      if (body.pairingId !== undefined) {
        const pairing = await db.pairing.findUnique({
          where: { id: body.pairingId },
          select: { id: true, roundId: true, chess960Sp: true },
        });
        if (!pairing || pairing.roundId !== round.id) {
          return gameNotFound();
        }
        // Re-read under the lock: the game may have been deleted meanwhile
        // (the pre-check's 404 instead of a P2025 500).
        const previousSp = await underRoundLock(async (tx) => {
          const locked = await tx.pairing.findFirst({
            where: { id: pairing.id, roundId: round.id },
            select: { id: true, chess960Sp: true },
          });
          if (!locked) exit(gameNotFound());
          await tx.pairing.update({ where: { id: pairing.id }, data: { chess960Sp: sp } });
          return locked.chess960Sp;
        });
        await audit({ scope: "pairing", pairingId: pairing.id, sp, previousSp });
      } else {
        const boardPairing = await db.boardPairing.findUnique({
          where: { id: body.boardPairingId! },
          select: { id: true, chess960Sp: true, teamPairing: { select: { roundId: true } } },
        });
        if (!boardPairing || boardPairing.teamPairing.roundId !== round.id) {
          return gameNotFound();
        }
        const previousSp = await underRoundLock(async (tx) => {
          const locked = await tx.boardPairing.findFirst({
            where: { id: boardPairing.id, teamPairing: { roundId: round.id } },
            select: { id: true, chess960Sp: true },
          });
          if (!locked) exit(gameNotFound());
          await tx.boardPairing.update({
            where: { id: boardPairing.id },
            data: { chess960Sp: sp },
          });
          return locked.chess960Sp;
        });
        await audit({
          scope: "boardPairing",
          boardPairingId: boardPairing.id,
          sp,
          previousSp,
        });
      }
      return NextResponse.json({ sp, fen: spToFen(sp) });
    }

    // Round-scope body.
    switch (mode) {
      case "ROUND": {
        const sp = explicitSp ?? drawSp();
        await underRoundLock((tx) =>
          tx.round.update({ where: { id: round.id }, data: { chess960Sp: sp } }),
        );
        await audit({ scope: "round", sp, previousSp: round.chess960Sp });
        return NextResponse.json({ sp, fen: spToFen(sp) });
      }
      case "TOURNAMENT": {
        const sp = explicitSp ?? drawSp();
        await db.tournament.update({ where: { id }, data: { chess960Sp: sp } });
        await audit({ scope: "tournament", sp, previousSp: tournament.chess960Sp });
        return NextResponse.json({ sp, fen: spToFen(sp) });
      }
      case "GAME": {
        // Only "redraw all games of this round" makes sense round-wide —
        // a single sp/fen for every game would defeat per-game mode.
        if (body.redraw !== true) {
          return NextResponse.json(
            { error: tApi("chess960ModeMismatch") },
            { status: 400 },
          );
        }
        // The games are read and redrawn under the round lock: a game
        // deleted meanwhile is simply not among them.
        const games = await underRoundLock(async (tx) => {
          const pairings = await tx.pairing.findMany({
            where: { roundId: round.id, blackPlayerId: { not: null } },
            select: { id: true, blackPlayerId: true },
          });
          const boardPairings = await tx.boardPairing.findMany({
            where: {
              teamPairing: { roundId: round.id },
              blackPlayerId: { not: null },
            },
            select: { id: true, blackPlayerId: true },
          });
          const drawn: Array<{ pairingId?: string; boardPairingId?: string; sp: number; fen: string }> = [];
          for (const p of pairings) {
            const sp = drawSp();
            await tx.pairing.update({ where: { id: p.id }, data: { chess960Sp: sp } });
            drawn.push({ pairingId: p.id, sp, fen: spToFen(sp) });
          }
          for (const b of boardPairings) {
            const sp = drawSp();
            await tx.boardPairing.update({ where: { id: b.id }, data: { chess960Sp: sp } });
            drawn.push({ boardPairingId: b.id, sp, fen: spToFen(sp) });
          }
          return drawn;
        });
        await audit({ scope: "round-redraw-all", count: games.length });
        return NextResponse.json({ games });
      }
    }
  },
);
