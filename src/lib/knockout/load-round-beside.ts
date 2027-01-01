import type { Prisma } from "@/generated/prisma/client";
import { loserIndexBeside } from "./parallel-rounds";
import { startsSplit } from "./split-start";

export interface BracketOfRound {
  tournament: { koBracketFormat?: string | null; koAllStartUpper?: boolean | null };
}

/**
 * Double elimination: the other bracket's round played at the same time as
 * this one, with its boards; null for every other round. Upper and lower
 * matches share one set of boards (docs/plans/double-elimination.md).
 */
export async function loadRoundBeside(
  client: Pick<Prisma.TransactionClient, "round">,
  round: BracketOfRound & { tournamentId: string; stageId?: string | null; koBracketType?: string | null; koRoundIndex?: number | null; koTiebreakStage?: string | null },
): Promise<{ id: string; roundNumber: number; status: string; boards: number[] } | null> {
  if (round.tournament.koBracketFormat !== "DOUBLE_ELIMINATION" || round.koTiebreakStage) return null;
  const split = startsSplit(round.tournament);
  const index = round.koRoundIndex ?? 0;
  const other =
    round.koBracketType === "WINNER"
      ? { koBracketType: "LOSER" as const, koRoundIndex: loserIndexBeside(index, split) }
      : round.koBracketType === "LOSER"
        ? { koBracketType: "WINNER" as const, koRoundIndex: index + (split ? 0 : 1) }
        : null;
  if (!other || other.koRoundIndex < 0) return null;
  const found = await client.round.findFirst({
    where: { tournamentId: round.tournamentId, ...(round.stageId ? { stageId: round.stageId } : {}), ...other, koTiebreakStage: null },
    orderBy: { roundNumber: "desc" },
    select: { id: true, roundNumber: true, status: true, pairings: { select: { boardNumber: true } } },
  });
  return found && { id: found.id, roundNumber: found.roundNumber, status: found.status, boards: found.pairings.map((p) => p.boardNumber) };
}
