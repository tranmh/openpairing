/** The round clock's reads and its one writer (docs/plans/tournament-day.md). */
import type { Actor } from "@/lib/audit/actor";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { applyClockAction, graceOf, type ClockAction, type ClockAnswer, type RoundClock } from "./clock";
import { publishHall } from "./hub";

const SELECT = { roundNumber: true, dateTime: true, graceMinutes: true, pausedAt: true } as const;
type Row = { roundNumber: number; dateTime: Date; graceMinutes: number | null; pausedAt: Date | null };

export function clockOfRound(rows: readonly Row[], round: number): RoundClock | null {
  const row = rows.find((r) => r.roundNumber === round);
  return row ? { round, startsAt: row.dateTime.toISOString(), graceMinutes: graceOf(rows, round), pausedAt: row.pausedAt?.toISOString() ?? null } : null;
}

export const loadClockRows = (tournamentId: string): Promise<Row[]> => db.roundSchedule.findMany({ where: { tournamentId }, orderBy: { roundNumber: "asc" }, select: SELECT });

/** The round the hall waits for or plays: the first one paired and not finished, else the one after the last finished. */
export async function clockRound(tournamentId: string): Promise<number> {
  const [open, done] = await Promise.all([
    db.round.findFirst({ where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS"] } }, orderBy: { roundNumber: "asc" }, select: { roundNumber: true } }),
    db.round.findFirst({ where: { tournamentId, status: "COMPLETED" }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } }),
  ]);
  return open?.roundNumber ?? (done?.roundNumber ?? 0) + 1;
}

/** The clock of the current round with the server's time. */
export async function loadClock(tournamentId: string): Promise<ClockAnswer> {
  const [round, rows] = await Promise.all([clockRound(tournamentId), loadClockRows(tournamentId)]);
  return { now: new Date().toISOString(), clock: clockOfRound(rows, round) };
}

/** False: the round has no start time yet. */
export async function changeClock(tournamentId: string, action: ClockAction, actor: Actor): Promise<boolean> {
  const where = { tournamentId_roundNumber: { tournamentId, roundNumber: action.round } };
  const changed = await db.$transaction(async (tx) => {
    await lockTournamentRow(tx, tournamentId);
    const before = await tx.roundSchedule.findUnique({ where, select: SELECT });
    const after = applyClockAction(before, action, new Date());
    if (!after) return false;
    await tx.roundSchedule.upsert({ where, create: { tournamentId, roundNumber: action.round, ...after }, update: after });
    await logAudit(
      { tournamentId, actor, type: "SCHEDULE_UPDATED", entity: { type: "tournament", id: tournamentId }, before: { schedules: before ? [before] : [] }, after: { schedules: [{ roundNumber: action.round, ...after }] } },
      tx,
    );
    return true;
  });
  if (changed) publishHall(tournamentId);
  return changed;
}
