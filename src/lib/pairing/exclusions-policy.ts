/**
 * Where exclusions (announced byes, `ExcludedRound`) take effect. Pure; the
 * exclusions PUT (EXCLUSIONS_NOT_SWISS / EXCLUSIONS_ROUND_STARTED blocks,
 * docs/plans/arbiter-flexibility.md, Phase 4) and the pairing view's gate
 * (`computeRoundGates`) decide with the same rules.
 *
 * Readers of exclusions: the Swiss generation (a PENDING placeholder's
 * exclusions pair the player out), the manual Swiss round, and regenerate —
 * which runs the Swiss engine for a Swiss round and for a round robin in
 * manual mode. Nothing else (team systems, brackets, WAM, an automatic round
 * robin) reads them.
 */
import { isSystem, type SystemInput } from "@/lib/tournament-types";

/** Would exclusions stored for a round of `system` ever be read? */
export function exclusionsTakeEffect(system: SystemInput, rrMode: string | null | undefined): boolean {
  if (isSystem(system, "SWISS")) return true;
  return isSystem(system, "ROUND_ROBIN") && rrMode === "manual";
}

/** A round with results (or finished) is paired already: its exclusions are never read again. */
export function exclusionsRoundStarted(status: string): boolean {
  return status === "IN_PROGRESS" || status === "COMPLETED";
}
