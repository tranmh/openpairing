import type { StagePairingSystem } from "@/generated/prisma/client";
import type { TournamentType } from "@/generated/prisma/client";
import { isKnockoutSystem, isSystem, isTeamSystem } from "@/lib/tournament-types";
import { stageSystemForTournamentType } from "./mapping";

/**
 * Which pairings VIEW a stage's rounds belong in — the fix for the Phase-9 gap
 * recorded in docs/qa/multi-stage-transition.md ("the pairings page still renders
 * the tournament type's view for every stage, so a KO stage's rounds appear in the
 * Swiss list view rather than a bracket").
 *
 * The dispatch key is the **stage's** `pairingSystem`, never `Tournament.type`:
 * `tournament.type` is pinned to stage 0's system for backward compatibility (plan
 * §Architecture decisions 1), so in a `SWISS → KNOCKOUT` pipeline it says "SWISS"
 * for the whole event and the bracket can never be reached through it.
 *
 * Three views exist, and `PLACEMENT_BRACKET` deliberately does NOT map to the
 * bracket one:
 *
 * - `BRACKET` — `KnockoutView`. It renders a single-elimination tree derived from
 *   one bracket depth (`Tournament.koTotalRounds`) and one `koBracketType:
 *   "WINNER"` chain.
 * - `TEAM` — `TeamPairingsView` (board-level result entry per match).
 * - `LIST` — `PairingsView`, the board list. This is where a placement bracket goes:
 *   its rounds hold several independent sub-brackets at once (the final, the
 *   3rd-place match and the 7th/8th-place decider share a round), it deliberately
 *   never writes `koTotalRounds`, and its interesting labels are per MATCH
 *   (`placementMatchLabels` / `buildPlacementLabel`), not per round. Feeding it to
 *   the KO tree would draw one wrong tree instead of showing the games; the list
 *   view shows every pairing correctly and the place labels ride along with the
 *   round label.
 */
export type PairingViewKind = "LIST" | "TEAM" | "BRACKET";

export function pairingViewForStage(system: StagePairingSystem): PairingViewKind {
  if (isKnockoutSystem(system)) return "BRACKET";
  if (isTeamSystem(system)) return "TEAM";
  return "LIST";
}

/**
 * The view a CLASSIC (single-stage) tournament renders, expressed through the same
 * enum so the page has one dispatch instead of two.
 *
 * Pinned to be identical to the page's pre-pipeline ternary chain for all seven
 * tournament types — that is what keeps a classic tournament's DOM unchanged:
 * KNOCKOUT/KNOCKOUT_TEAM → bracket, the other team types → team, Swiss/RR/WAM →
 * list.
 */
export function pairingViewForTournamentType(type: TournamentType): PairingViewKind {
  return pairingViewForStage(stageSystemForTournamentType(type));
}

/**
 * Whether the bracket data loader has to read `Pairing` (individual) or
 * `TeamPairing` (team) rows — `null` when no bracket is on show.
 */
export function bracketEntrantKind(
  system: StagePairingSystem,
): "individual" | "team" | null {
  if (isSystem(system, "KNOCKOUT")) return "individual";
  if (isSystem(system, "KNOCKOUT_TEAM")) return "team";
  return null;
}
