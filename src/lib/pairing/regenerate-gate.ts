/**
 * What the regenerate POST (`rounds/[roundNumber]/regenerate`) refuses before
 * it plans: the system gate and the two explained blocks. Pure: the route
 * answers the gate's 400 and raises the blocks.
 */
import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { effectiveSystem, isSystem } from "@/lib/tournament-types";

/**
 * RISK-027: regenerate runs the individual Swiss engine and rewrites the
 * round's Pairing rows. On any other system that destroys the round: a KO
 * bracket loses its slots, a Berger schedule is replaced by a Swiss
 * pairing, a team round gets individual pairings. The system is the one of
 * the round's stage (tournament type as fallback), the key generation
 * dispatches on. A manual-mode round robin is paired by hand and the UI
 * offers to re-pair it with the engine, so it stays allowed.
 */
export function regenerateSystemGate(
  tournament: { type: TournamentType },
  roundStage: { pairingSystem: StagePairingSystem } | null,
): { allowed: boolean; manualRoundRobin: boolean } {
  const roundSystem = effectiveSystem(tournament, roundStage);
  const manualRoundRobin =
    isSystem(roundSystem, "ROUND_ROBIN") &&
    ((tournament as { rrMode?: string }).rrMode ?? "standard") === "manual";
  return { allowed: isSystem(roundSystem, "SWISS") || manualRoundRobin, manualRoundRobin };
}

/**
 * `meta.mode` of the full regenerate's ROUND_REGENERATED entry (the
 * keep-paired regenerate writes "swiss-keep-paired"): which system the
 * engine re-paired the round for, as `regenerateSystemGate` decided.
 */
export function fullRegenerateMode(manualRoundRobin: boolean): "swiss-full" | "round-robin-manual-full" {
  return manualRoundRobin ? "round-robin-manual-full" : "swiss-full";
}

/**
 * A round of a cut-seeded stage (made by hand, docs/plans/arbiter-
 * flexibility.md final review, finding 11): the engine would pair the
 * whole field, not the stage's roster — the round stays in the editor.
 * Only a stage after the first can have come from a cut (the route asks
 * `isCutSeededScoreStage` when `roundStage.index > 0`).
 */
export function cutSeededStageBlock() {
  return {
    code: "STAGE_SYSTEM_NOT_WIRED" as const,
    legacyCode: "STAGE_SYSTEM_NOT_WIRED",
    error: { ns: "stagesApi", key: "stageSystemNotYetSupported" },
    workarounds: ["openPairings"] as const,
  } satisfies BlockInstance;
}

/**
 * A round with pairings made by hand (?manual=1, the pairing editor) is
 * never replaced silently: the acknowledgeable REGENERATE_HAND_MADE_ROUND
 * block says the hand-made pairings go (docs/plans/arbiter-flexibility.md,
 * Phase 2). "Pair the rest" keeps them and needs no acknowledgement.
 */
export function isHandMadeRegenerate(keepPaired: boolean, round: { pairings?: readonly unknown[] }): boolean {
  return !keepPaired && (round.pairings?.length ?? 0) > 0;
}

/** The REGENERATE_HAND_MADE_ROUND block of round `roundNumber`. */
export function handMadeRoundBlock(roundNumber: number) {
  return {
    code: "REGENERATE_HAND_MADE_ROUND" as const,
    error: { ns: "tournamentApi", key: "regenerateReplacesHandMadePairings" },
    params: { roundNumber },
  } satisfies BlockInstance;
}
