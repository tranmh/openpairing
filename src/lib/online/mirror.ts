// Online play (docs/plans/online-play.md): every online game is mirrored into
// a `BroadcastGame` row of the tournament's one ONLINE broadcast source, so
// the public Games tab, the kiosk games view and the PGN download show it
// with no code of their own.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { resultTag } from "./outcome";
import { buildPgn } from "./pgn";
import { GAME_INCLUDE, playerNames, venueBoardOf, type GameRow } from "./store";
import type { OnlineResult } from "./types";
import { splitClocks, splitMoves } from "./types";

type Tx = Prisma.TransactionClient;

/**
 * The tournament's ONLINE broadcast source, created on first use (ACTIVE,
 * whole tournament). Should two first uses race, both rows hold games; the
 * oldest is the one every later call finds.
 */
export async function ensureOnlineSource(tx: Tx, tournamentId: string): Promise<string> {
  const existing = await tx.broadcastSource.findFirst({
    where: { tournamentId, kind: "ONLINE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.broadcastSource.create({
    data: { tournamentId, kind: "ONLINE", status: "ACTIVE", roundId: null },
    select: { id: true },
  });
  return created.id;
}

/** "900+10": the tournament's time control as the PGN TimeControl tag. */
export function timeControlOf(row: GameRow): string {
  return `${row.tournament.onlineBaseMinutes * 60}+${row.tournament.onlineIncrementSeconds}`;
}

/** The game as PGN (with %clk), as the mirror and the PGN download serve it. */
export function pgnOf(row: GameRow): string {
  const { white, black } = playerNames(row);
  return buildPgn({
    startFen: row.startFen,
    moves: splitMoves(row.moves),
    clocks: splitClocks(row.clocks),
    result: row.result as OnlineResult | null,
    event: row.tournament.name,
    round: row.round.roundNumber,
    board: venueBoardOf(row),
    white,
    black,
    timeControl: timeControlOf(row),
    date: row.startedAt,
  });
}

/** The BroadcastGame columns of a game's mirror (without its pairing key). */
function mirrorData(row: GameRow, sourceId: string, options: { lastMoveAt?: Date } = {}) {
  const tag = resultTag(row.result as OnlineResult | null);
  const live = row.status === "ACTIVE" || row.status === "PAUSED";
  return {
    sourceId,
    roundId: row.roundId,
    status: live ? ("LIVE" as const) : ("FINISHED" as const),
    pgn: pgnOf(row),
    currentFen: row.currentFen,
    moveCount: row.ply,
    whiteClockSec: Math.floor(row.whiteMs / 1000),
    blackClockSec: Math.floor(row.blackMs / 1000),
    resultTag: tag === "*" ? null : tag,
    venueBoard: venueBoardOf(row),
    lastError: null,
    ...(options.lastMoveAt ? { lastMoveAt: options.lastMoveAt } : {}),
  };
}

/**
 * Upserts the game's BroadcastGame row (keyed by its pairing / board
 * pairing). A row another source holds for that pairing is taken over.
 * `lastMoveAt` is written only when given (a move was just played).
 */
export async function mirrorGame(tx: Tx, row: GameRow, options: { lastMoveAt?: Date } = {}): Promise<void> {
  const sourceId = await ensureOnlineSource(tx, row.tournamentId);
  const data = mirrorData(row, sourceId, options);
  if (row.pairingId) {
    await tx.broadcastGame.upsert({
      where: { pairingId: row.pairingId },
      create: { ...data, pairingId: row.pairingId },
      update: data,
    });
  } else if (row.boardPairingId) {
    await tx.broadcastGame.upsert({
      where: { boardPairingId: row.boardPairingId },
      create: { ...data, boardPairingId: row.boardPairingId },
      update: data,
    });
  }
}

/**
 * Rebuilds the mirror of every online game of a tournament restored or
 * imported from a backup (docs/plans/online-play.md, "Saved games"): the
 * backup carries the games, not their BroadcastGame rows. Runs in the
 * restore / import transaction after the games were written: every row it
 * writes is new (the pairings are), the ONLINE source is found or created.
 * The new rows are written with one `createMany`; a tournament without
 * online games writes nothing.
 */
export async function rebuildOnlineMirror(tx: Tx, tournamentId: string): Promise<number> {
  const rows = await tx.onlineGame.findMany({ where: { tournamentId }, include: GAME_INCLUDE });
  if (rows.length === 0) return 0;
  const sourceId = await ensureOnlineSource(tx, tournamentId);
  await tx.broadcastGame.createMany({
    data: rows.map((row) => ({
      ...mirrorData(row, sourceId),
      ...(row.pairingId ? { pairingId: row.pairingId } : { boardPairingId: row.boardPairingId }),
      lastMoveAt: row.finishedAt ?? row.startedAt,
    })),
  });
  return rows.length;
}

/**
 * Bumps `Tournament.broadcastRevision` (the public snapshots' 304 key). Its
 * own statement, after the game's transaction committed: never inside it
 * (a restore holds the Tournament row and then cascades into game rows).
 */
export async function bumpBroadcastRevision(tournamentId: string): Promise<void> {
  await db.tournament.updateMany({
    where: { id: tournamentId },
    data: { broadcastRevision: { increment: 1 } },
  });
}

/**
 * Deletes the ONLINE source's mirror rows of these rounds that lost their
 * pairing / board pairing. A BroadcastGame hangs on its pairing with
 * `onDelete: SetNull` (an external source's game is matched again), so a
 * pairing deleted by a regenerate or a pairing editor — its OnlineGame
 * cascading away — would leave the mirror behind as an unmatched game the
 * public Games tab still shows. Called in the same transaction, right after
 * the writer deleted the round's pairings (under its round lock; BroadcastGame
 * rows sit under the Round row in the global lock order). A whole round
 * deleted needs nothing: the mirror cascades with its round.
 */
export async function deleteOnlineMirror(tx: Tx, roundIds: readonly string[]): Promise<void> {
  if (roundIds.length === 0) return;
  await tx.broadcastGame.deleteMany({
    where: {
      roundId: { in: [...roundIds] },
      pairingId: null,
      boardPairingId: null,
      source: { kind: "ONLINE" },
    },
  });
}
