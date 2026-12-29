// Online play (docs/plans/online-play.md): how an OnlineGame row is read,
// locked and shown. Server-only.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import type { GameColumns } from "./decide";
import { isChess960Start } from "./rules";
import type { SeatedGame } from "./seat";
import type { OnlineGameView, OnlineResult, OnlineStatus, Seat, Termination } from "./types";
import { splitMoves } from "./types";

type Tx = Prisma.TransactionClient;

const PLAYER_NAME = { select: { name: true } } as const;

/** What every reader of a game needs: names, board, round, the tournament's settings. */
export const GAME_INCLUDE = {
  round: { select: { roundNumber: true } },
  tournament: {
    select: { name: true, onlineBaseMinutes: true, onlineIncrementSeconds: true, onlineChatEnabled: true },
  },
  pairing: {
    select: {
      boardNumber: true,
      whitePlayerId: true,
      blackPlayerId: true,
      whitePlayer: PLAYER_NAME,
      blackPlayer: PLAYER_NAME,
    },
  },
  boardPairing: {
    select: {
      boardNumber: true,
      whitePlayerId: true,
      blackPlayerId: true,
      whitePlayer: PLAYER_NAME,
      blackPlayer: PLAYER_NAME,
      teamPairing: {
        select: {
          id: true,
          matchNumber: true,
          // The venue board (`venueBoardOf`): this match's boards, and every match of the round with its board count.
          boardPairings: { select: { id: true, boardNumber: true } },
          round: {
            select: {
              teamPairings: {
                orderBy: TEAM_MATCH_ORDER,
                select: { id: true, _count: { select: { boardPairings: true } } },
              },
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.OnlineGameInclude;

export type GameRow = Prisma.OnlineGameGetPayload<{ include: typeof GAME_INCLUDE }>;

/** The game's pairing or board pairing (exactly one is set). */
function seatSource(row: GameRow) {
  return row.pairing ?? row.boardPairing;
}

/** The player ids of the two seats, for `seatOf`. */
export function seatedGame(row: GameRow): SeatedGame {
  const source = seatSource(row);
  return { whitePlayerId: source?.whitePlayerId ?? "", blackPlayerId: source?.blackPlayerId ?? null };
}

/** The board within its match (team boards) or the pairing's board number. */
export const boardNumberOf = (row: GameRow): number => seatSource(row)?.boardNumber ?? 0;

/**
 * The board number at the venue, as the broadcast feature numbers it
 * (`candidatesFromTeamRound` in `broadcast/candidates.ts`): a pairing keeps
 * its board number; a team board counts 1..N across the round's matches in
 * `TEAM_MATCH_ORDER`, each match's boards by board number. So two matches
 * of a team round never share a board in the public Games tab and the PGN.
 */
export function venueBoardOf(row: GameRow): number {
  const board = row.boardPairing;
  if (!board) return boardNumberOf(row);
  const match = board.teamPairing;
  let before = 0;
  for (const other of match.round.teamPairings) {
    if (other.id === match.id) break;
    before += other._count.boardPairings;
  }
  const within = [...match.boardPairings]
    .sort((a, b) => a.boardNumber - b.boardNumber || a.id.localeCompare(b.id))
    .findIndex((b) => b.id === row.boardPairingId);
  return before + (within >= 0 ? within + 1 : board.boardNumber);
}

export function playerNames(row: GameRow): { white: string; black: string } {
  const source = seatSource(row);
  return { white: source?.whitePlayer.name ?? "?", black: source?.blackPlayer?.name ?? "?" };
}

/** The columns a `decide*` function reads. */
export function gameColumns(row: GameRow): GameColumns {
  return {
    status: row.status as OnlineStatus,
    startFen: row.startFen,
    currentFen: row.currentFen,
    moves: row.moves,
    clocks: row.clocks,
    ply: row.ply,
    drawOfferBy: row.drawOfferBy as Seat | null,
    whiteMs: row.whiteMs,
    blackMs: row.blackMs,
    incrementMs: row.incrementMs,
    turnStartedAt: row.turnStartedAt,
  };
}

/**
 * Locks the game row (`FOR UPDATE`) and reads it. Null when the row is gone
 * (its round or pairing was deleted). Takes only this row: no Round lock.
 */
export async function lockGame(tx: Tx, id: string): Promise<GameRow | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OnlineGame" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows?.length) return null;
  return tx.onlineGame.findUnique({ where: { id }, include: GAME_INCLUDE });
}

/**
 * The view a client gets. The stored clocks go out as they are, with
 * `turnStartedAt` and the server's clock: the client computes the running side.
 */
export function toView(row: GameRow, now: Date): OnlineGameView {
  const { white, black } = playerNames(row);
  return {
    id: row.id,
    version: row.version,
    status: row.status as OnlineStatus,
    startFen: row.startFen,
    moves: splitMoves(row.moves),
    whiteMs: row.whiteMs,
    blackMs: row.blackMs,
    incrementMs: row.incrementMs,
    turnStartedAt: row.turnStartedAt?.getTime() ?? null,
    serverNow: now.getTime(),
    drawOfferBy: row.drawOfferBy as Seat | null,
    termination: row.termination as Termination | null,
    result: row.result as OnlineResult | null,
    roundNumber: row.round.roundNumber,
    boardNumber: boardNumberOf(row),
    white,
    black,
    chess960: isChess960Start(row.startFen),
  };
}

export function loadGame(id: string): Promise<GameRow | null> {
  return db.onlineGame.findUnique({ where: { id }, include: GAME_INCLUDE });
}

export async function loadGameView(id: string, now: Date = new Date()): Promise<OnlineGameView | null> {
  const row = await loadGame(id);
  return row ? toView(row, now) : null;
}

/** The game of a pairing or a board pairing (after a restart replaced it), or null. */
export function loadGameOfBoard(source: { pairingId?: string | null; boardPairingId?: string | null }): Promise<GameRow | null> {
  if (source.pairingId) return db.onlineGame.findUnique({ where: { pairingId: source.pairingId }, include: GAME_INCLUDE });
  if (source.boardPairingId) {
    return db.onlineGame.findUnique({ where: { boardPairingId: source.boardPairingId }, include: GAME_INCLUDE });
  }
  return Promise.resolve(null);
}
