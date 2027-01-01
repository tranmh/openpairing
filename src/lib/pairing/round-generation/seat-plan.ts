import { loadStageSeating, type StageSeating } from "@/lib/follow-up/board-offsets";
import { db } from "@/lib/db";
import { fixedBoardsOf, seatPlannedRounds, type FixedBoards } from "@/lib/pairing/boards";
import { loadRoundBeside, type BracketOfRound } from "@/lib/knockout/load-round-beside";
import type { GenerationPlan, PlannedPairing, PlanResult } from "./plan";

/**
 * The boards of a finished plan's individual rounds (src/lib/pairing/boards.ts):
 * one per knockout match, the players' fixed boards respected. Team matches
 * seat by lineup and are left alone.
 */
export function seatPlan(plan: GenerationPlan, fixed: FixedBoards, beside: readonly number[] = [], stage: StageSeating | null = null): GenerationPlan {
  if (!plan.rounds.some((r) => r.pairings.length > 0)) return plan;
  // A bracket's rounds of one plan are played side by side; a schedule's one after the other.
  const parallel = plan.generator === "knockout-individual" || plan.generator === "knockout-double-elim";
  const rounds = seatPlannedRounds(plan.rounds, fixed, parallel, beside, stage);
  // "Pair the rest" writes from its statements, not from `rounds`: the same new numbers there.
  const ops = plan.data.ops as unknown as { data: PlannedPairing }[] | undefined;
  if (!ops || rounds[0] === plan.rounds[0]) return { ...plan, rounds };
  const newBoard = new Map(plan.rounds[0].pairings.map((p, i) => [p.boardNumber, rounds[0].pairings[i].boardNumber]));
  const seated = ops.map((op) => ({
    ...op,
    data: { ...op.data, boardNumber: newBoard.get(op.data.boardNumber) ?? op.data.boardNumber },
  }));
  return { ...plan, rounds, data: { ...plan.data, ops: seated as unknown as GenerationPlan["data"][string] } };
}

export async function seatPlanned(planned: PlanResult, fixed: FixedBoards, bracket?: (BracketOfRound & { tournamentId: string; stageId?: string | null }) | null, tournamentId = bracket?.tournamentId): Promise<PlanResult> {
  if (!planned.ok) return planned;
  // A lower round paired again (it had been deleted): beside the upper one that stayed.
  const [only, other] = planned.plan.rounds;
  const alone = bracket && planned.plan.generator === "knockout-double-elim" && other === undefined && only?.fields.koBracketType === "LOSER";
  const beside = alone ? await loadRoundBeside(db, { ...bracket, ...only.fields }) : null;
  return { ok: true, plan: seatPlan(planned.plan, fixed, beside?.boards, tournamentId ? await loadStageSeating(tournamentId) : null) };
}

/** The tournament's fixed boards (read by the generation prelude and the regenerate route). */
export async function loadFixedBoards(tournamentId: string): Promise<FixedBoards> {
  const players = await db.player.findMany({
    where: { tournamentId, active: true, boardNumberPair: { not: null } },
    select: { id: true, boardNumberPair: true },
  });
  return fixedBoardsOf(players ?? []);
}
