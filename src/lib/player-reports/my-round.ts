/** A player's own view of the current round: board, place in the hall, clock, the opponent's delay. */
import { db } from "@/lib/db";
import type { RoundClock } from "@/lib/hall/clock";
import { clockOfRound, loadClockRows } from "@/lib/hall/clock-store";
import { placeOf, readLayout, type TablePlace } from "@/lib/hall/plan";
import { loadHallRound } from "@/lib/hall/tables";
import { currentGames } from "./store";

export interface MyRoundPlayer {
  id: string;
  name: string;
  withdrawn: boolean;
  /** An account or a confirmed address; an access slip may not withdraw. */
  mayWithdraw: boolean;
  game: {
    id: string;
    round: number;
    table: number | null;
    place: TablePlace | null;
    white: boolean;
    /** Null: a bye. */
    opponent: string | null;
    decided: boolean;
    clock: RoundClock | null;
    /** Nothing but the minutes: a reason is for the arbiter. */
    opponentLate: number | null;
    late: number | null;
    cancelled: boolean;
  } | null;
}

export interface MyRound {
  now: string;
  /** The tournament is rated for the DWZ: the calculator is offered. */
  ratedNational?: boolean;
  players: MyRoundPlayer[];
}

export async function loadMyRound(tournamentId: string, playerIds: ReadonlySet<string>, mayWithdraw: ReadonlySet<string>): Promise<MyRound> {
  const now = new Date().toISOString();
  if (playerIds.size === 0) return { now, players: [] };
  const [players, games, rows, plan, tournament] = await Promise.all([
    db.player.findMany({ where: { tournamentId, id: { in: [...playerIds] } }, orderBy: { name: "asc" }, select: { id: true, name: true, active: true, withdrawnAt: true } }),
    currentGames(tournamentId, [...playerIds]),
    loadClockRows(tournamentId),
    db.hallPlan.findUnique({ where: { tournamentId } }),
    db.tournament.findUnique({ where: { id: tournamentId }, select: { ratedNational: true } }),
  ]);
  const layout = readLayout(plan?.layout);
  const tables = new Map<string, number>();
  for (const round of new Set([...games.values()].map((g) => g.round))) {
    for (const table of (await loadHallRound(tournamentId, round, true))?.tables ?? []) for (const game of table.games) tables.set(game, table.number);
  }
  const reports = await db.playerReport.findMany({ where: { gameId: { in: [...games.values()].map((g) => g.id) }, status: { in: ["OPEN", "DONE"] } }, select: { playerId: true, gameId: true, kind: true, minutes: true, status: true } });
  return {
    now,
    ratedNational: tournament?.ratedNational,
    players: players
      .filter((p) => p.active || p.withdrawnAt)
      .map((p) => {
        const found = games.get(p.id);
        // A line-up that is not public yet names no opponent here either.
        const game = found?.black && !tables.has(found.id) ? undefined : found;
        const of = (own: boolean, kind: string) => reports.find((r) => r.gameId === game?.id && (r.playerId === p.id) === own && r.kind === kind && r.status === "OPEN");
        const table = game ? (tables.get(game.id) ?? null) : null;
        return {
          id: p.id,
          name: p.name,
          withdrawn: !p.active,
          mayWithdraw: mayWithdraw.has(p.id),
          game: game
            ? {
                id: game.id, round: game.round, table: game.black ? table : null, place: game.black && table !== null ? placeOf(layout, table) : null, white: game.white.id === p.id,
                opponent: game.black ? (game.white.id === p.id ? game.black.name : game.white.name) : null, decided: game.decided, clock: clockOfRound(rows, game.round),
                opponentLate: game.decided ? null : (of(false, "LATE")?.minutes ?? null), late: of(true, "LATE")?.minutes ?? null, cancelled: of(true, "CANCEL") !== undefined,
              }
            : null,
        };
      }),
  };
}
