// Online play (docs/plans/online-play.md, "Saved games"): the stored games of
// a player (portal "My games") and of a tournament (the arbiter's Online
// tab), and a game's PGN.

import type { GameResult, Prisma, RoundStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { pgnOf } from "./mirror";
import { seatOf } from "./seat";
import { countStartable } from "./start-round";
import { boardNumberOf, GAME_INCLUDE, playerNames, seatedGame, toView, type GameRow } from "./store";
import type { OnlineGameView, OnlineStatus, Seat } from "./types";

/** One line of a player's game list. */
export interface PlayerGameEntry {
  id: string;
  roundNumber: number;
  boardNumber: number;
  white: string;
  black: string;
  status: OnlineStatus;
  result: GameResult | null;
  seat: Seat | null;
}

/** Within a round: by board (team boards: by match, then board). */
const byBoard = (a: GameRow, b: GameRow): number =>
  (a.boardPairing?.teamPairing.matchNumber ?? 0) - (b.boardPairing?.teamPairing.matchNumber ?? 0) ||
  boardNumberOf(a) - boardNumberOf(b);
const byRoundDesc = (a: GameRow, b: GameRow): number => b.round.roundNumber - a.round.roundNumber || byBoard(a, b);
const byRoundAsc = (a: GameRow, b: GameRow): number => a.round.roundNumber - b.round.roundNumber || byBoard(a, b);

/** Every game of the tournament the visitor (`playerIds`) played or plays in. */
export async function listPlayerGames(tournamentId: string, playerIds: ReadonlySet<string>): Promise<PlayerGameEntry[]> {
  if (playerIds.size === 0) return [];
  const ids = [...playerIds];
  const seatWhere = (): Prisma.PairingWhereInput & Prisma.BoardPairingWhereInput => ({
    OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
  });
  const rows = await db.onlineGame.findMany({
    where: { tournamentId, OR: [{ pairing: seatWhere() }, { boardPairing: seatWhere() }] },
    include: GAME_INCLUDE,
  });
  return rows.sort(byRoundDesc).map((row) => {
    const { white, black } = playerNames(row);
    return {
      id: row.id,
      roundNumber: row.round.roundNumber,
      boardNumber: boardNumberOf(row),
      white,
      black,
      status: row.status as OnlineStatus,
      result: row.result,
      seat: seatOf(seatedGame(row), playerIds),
    };
  });
}

export type ArbiterGameView = OnlineGameView & { settled: boolean };

/** Every game of the tournament, round by round, board by board. */
export async function listTournamentGames(tournamentId: string, now: Date): Promise<ArbiterGameView[]> {
  const rows = await db.onlineGame.findMany({ where: { tournamentId }, include: GAME_INCLUDE });
  return rows
    .sort(byRoundAsc)
    .map((row) => ({ ...toView(row, now), settled: row.settledAt !== null }));
}

export interface ArbiterRoundEntry {
  roundNumber: number;
  status: RoundStatus;
  /** Boards the start would (re)start now. */
  startable: number;
}

/** The arbiter's overview: `GET /api/tournaments/[id]/online`. */
export async function loadArbiterOverview(
  tournamentId: string,
  now: Date,
): Promise<{ rounds: ArbiterRoundEntry[]; games: ArbiterGameView[] }> {
  const rounds = await db.round.findMany({
    where: { tournamentId },
    orderBy: { roundNumber: "asc" },
    select: { id: true, roundNumber: true, status: true },
  });
  const entries: ArbiterRoundEntry[] = [];
  for (const round of rounds) {
    const open = round.status === "PAIRED" || round.status === "IN_PROGRESS";
    entries.push({
      roundNumber: round.roundNumber,
      status: round.status,
      startable: open ? await countStartable(tournamentId, round.id) : 0,
    });
  }
  return { rounds: entries, games: await listTournamentGames(tournamentId, now) };
}

/** The game as PGN; null when it is gone. */
export async function gamePgn(gameId: string): Promise<string | null> {
  const row = await db.onlineGame.findUnique({ where: { id: gameId }, include: GAME_INCLUDE });
  return row ? pgnOf(row) : null;
}
