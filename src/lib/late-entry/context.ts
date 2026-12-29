/**
 * Reads what a late entry needs to know about a tournament
 * (docs/plans/arbiter-flexibility.md, Phase 4): the system in effect (the
 * active stage's), the rounds of that stage, and the settings the missed
 * rounds are scored and checked with. Read-only; the writers re-check the
 * round status under the round lock.
 */
import type { FideModeStatus, StagePairingSystem, Stage } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { effectiveSystem } from "@/lib/tournament-types";
import { pickActiveStage } from "@/lib/stages/active-stage";
import { lateEntrySituation, type LateEntrySituation, type RoundState } from "./missed-rounds";

type Client = Pick<typeof defaultDb, "tournament" | "stage" | "round">;

export interface LateEntryContext {
  system: StagePairingSystem;
  situation: LateEntrySituation;
  /** The rounds of the stage in effect. */
  rounds: RoundState[];
  /** Knockout: the stage's first bracket round is paired and nothing later exists. */
  koFirstRoundPaired: boolean;
  fideMode: FideModeStatus;
  pointsForBye: number;
  pointsForRequestedBye: number;
  boardCount: number;
  /** The tournament's status and name: a finished one takes no entry (F-A2, ./completed.ts). */
  status?: string;
  name?: string;
  type?: string;
}

/**
 * The stage a late entrant joins: the only one, else the ACTIVE one, else the
 * first PENDING one, else the last (every stage completed).
 */
export function stageInEffect<S extends Pick<Stage, "id" | "status" | "index">>(stages: readonly S[]): S | null {
  // Sorted here: the query below has no `orderBy`.
  return pickActiveStage(stages, { single: "it", onAmbiguous: "first", onAllCompleted: "last", sort: true });
}

export async function loadLateEntryContext(
  tournamentId: string,
  entity: "player" | "team",
  client: Client = defaultDb,
): Promise<LateEntryContext | null> {
  const [tournament, stages, rounds] = await Promise.all([
    client.tournament.findUnique({
      where: { id: tournamentId },
      select: { type: true, fideMode: true, pointsForBye: true, pointsForRequestedBye: true, boardCount: true, status: true, name: true },
    }),
    client.stage.findMany({
      where: { tournamentId },
      select: { id: true, status: true, index: true, pairingSystem: true },
    }),
    client.round.findMany({
      where: { tournamentId },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, status: true, stageId: true },
    }),
  ]);
  if (!tournament) return null;
  const stage = stageInEffect(stages);
  const system = effectiveSystem(tournament, stage);
  const stageRounds: RoundState[] = rounds
    .filter((r) => !stage || stages.length === 1 || r.stageId === stage.id)
    .map((r) => ({ roundNumber: r.roundNumber, status: r.status }));
  const started = rounds.some((r) => r.status !== "PENDING");
  const situation = lateEntrySituation({ entity, system, rounds: stageRounds, started });
  const startedStageRounds = stageRounds.filter((r) => r.status !== "PENDING");
  return {
    system,
    situation,
    rounds: stageRounds,
    koFirstRoundPaired: startedStageRounds.length === 1 && startedStageRounds[0].status === "PAIRED",
    fideMode: tournament.fideMode,
    pointsForBye: tournament.pointsForBye,
    pointsForRequestedBye: tournament.pointsForRequestedBye,
    boardCount: tournament.boardCount,
    status: tournament.status,
    name: tournament.name,
    type: tournament.type,
  };
}
