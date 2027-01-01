/**
 * Boards of stages played at the same time: each stage has its own block, one
 * after the other, so no board number is given twice
 * (docs/plans/one-tournament-stages-weights-profile.md, 1.2). Team matches
 * have no stored table number.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { isTeamTournament } from "@/lib/tournament-types";

export interface StageSeats {
  id: string;
  sourceId: string;
  number: number;
  /** Boards the stage needs: half its entrants. */
  boards: number;
  offset: number | null;
  started: boolean;
}

/** Whether one of the two takes its entrants from the other: played one after the other. */
function inLine(a: StageSeats, b: StageSeats, byId: ReadonlyMap<string, StageSeats>): boolean {
  const above = (from: StageSeats, id: string): boolean => {
    for (let at: StageSeats | undefined = from; at; at = byId.get(at.sourceId)) if (at.sourceId === id) return true;
    return false;
  };
  return above(a, b.id) || above(b, a.id);
}

/** The blocks of the stages not begun yet; a stage that has begun keeps what it has (older ones: from board 1). Pure. */
export function planBoardOffsets(stages: readonly StageSeats[]): Map<string, number> {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const offsets = new Map(stages.map((s) => [s.id, s.started ? (s.offset ?? 0) : 0]));
  const placed = stages.filter((s) => s.started);
  for (const stage of [...stages].sort((a, b) => a.number - b.number)) {
    if (stage.started) continue;
    offsets.set(stage.id, Math.max(0, ...placed.filter((p) => !inLine(p, stage, byId)).map((p) => offsets.get(p.id)! + p.boards)));
    placed.push(stage);
  }
  return new Map([...offsets].filter(([id]) => !byId.get(id)!.started));
}

/** After a transfer, in its transaction. */
export async function writeBoardOffsets(tx: Prisma.TransactionClient, mainId: string): Promise<void> {
  const links = await tx.tournamentFollowUp.findMany({
    where: { mainId },
    select: { targetId: true, sourceId: true, number: true, boardOffset: true, target: { select: { type: true, _count: { select: { players: { where: { active: true } }, roundsList: { where: { status: { not: "PENDING" } } } } } } } },
  });
  if (links.some((l) => isTeamTournament(l.target.type))) return;
  const offsets = planBoardOffsets(
    links.map((l) => ({ id: l.targetId, sourceId: l.sourceId, number: l.number, boards: Math.ceil(l.target._count.players / 2), offset: l.boardOffset, started: l.target._count.roundsList > 0 })),
  );
  for (const [targetId, boardOffset] of offsets) await tx.tournamentFollowUp.update({ where: { targetId }, data: { boardOffset } });
}

export interface StageSeating {
  /** Boards before the stage's first one. */
  offset: number;
  /** Boards of the other stages' rounds under way (a stage may have grown past its block). */
  taken: number[];
}

/** Null: a tournament of its own, or a stage that numbers from 1 as before. */
export async function loadStageSeating(tournamentId: string): Promise<StageSeating | null> {
  const link = await db.tournamentFollowUp.findUnique({ where: { targetId: tournamentId }, select: { mainId: true, boardOffset: true } });
  if (!link || link.boardOffset === null) return null;
  const busy = await db.pairing.findMany({
    where: { round: { status: { in: ["PAIRED", "IN_PROGRESS"] }, tournament: { id: { not: tournamentId }, followUpOf: { is: { mainId: link.mainId } } } } },
    select: { boardNumber: true },
    distinct: ["boardNumber"],
  });
  return { offset: link.boardOffset, taken: busy.map((p) => p.boardNumber) };
}
