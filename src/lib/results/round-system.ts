/**
 * Which rule a round's results follow: a bracket round (its matches must
 * produce a winner — knockout, team knockout, placement bracket, a WAM
 * knockout phase, a tiebreak sub-round) or a score round (Swiss, round robin,
 * WAM groups).
 *
 * The round's own system decides, never the tournament type alone: a
 * knockout stage appended to a Swiss tournament keeps `type: "SWISS"`
 * (docs/plans/arbiter-flexibility.md, Phase 3), and its best-of-three match
 * decided 2–0 must complete the round, not wait for (or forfeit) game 3.
 * Order: the bracket columns, the round's stamped `pairingSystem`, its
 * stage's system, the tournament type.
 *
 * Pure but for `loadStagePairingSystem`, which reads through the client it
 * is given. Shared by result entry, force-complete and fill-random
 * (`round-status.ts`, `force-complete.ts`, `simulation/fill-round.ts`).
 */
import type { KoTiebreakStage, Prisma } from "@/generated/prisma/client";
import { isBracketSystem, isTournamentType, STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";

/** The columns of a round that name its system. All optional: a caller passes what it read. */
export interface RoundSystemShape {
  pairingSystem?: string | null;
  koRoundIndex?: number | null;
  koTiebreakStage?: KoTiebreakStage | null;
  koBracketType?: string | null;
  wamPhase?: string | null;
  /** The pairing system of the round's stage (`loadStagePairingSystem`), when known. */
  stagePairingSystem?: string | null;
}

/**
 * A round of a bracket. Rounds stamped before `Round.pairingSystem` existed
 * fall back to the bracket columns, then the stage's system, then the
 * tournament type.
 */
export function isBracketRound(round: RoundSystemShape, tournamentType: string): boolean {
  if (round.koTiebreakStage || round.koRoundIndex != null || round.koBracketType) return true;
  if (round.wamPhase && round.wamPhase !== "GROUP") return true;
  const system =
    round.pairingSystem ??
    round.stagePairingSystem ??
    (isTournamentType(tournamentType) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType] : null);
  return isBracketSystem(system);
}

/**
 * The stage's pairing system for `isBracketRound`'s fallback — read only when
 * the round carries no stamped system of its own (no query otherwise).
 */
export async function loadStagePairingSystem(
  client: Pick<Prisma.TransactionClient, "stage">,
  round: { pairingSystem?: string | null; stageId?: string | null },
): Promise<string | null> {
  if (round.pairingSystem || !round.stageId) return null;
  const stage = await client.stage.findUnique({
    where: { id: round.stageId },
    select: { pairingSystem: true },
  });
  return stage?.pairingSystem ?? null;
}
