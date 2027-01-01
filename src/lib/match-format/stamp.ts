/**
 * Writes the sections of a match onto its games (docs/plans/match-formats.md):
 * into a generation plan before it is saved, and onto the rows of a round that
 * is paired already (a game added by hand, other sections). Tiebreak
 * sub-rounds have their own format and are never stamped.
 */
import { phaseGameFields, phaseOfRound, type PhaseRound, type PhasesTournament } from "@/lib/round-phases/phases";
import type { Prisma } from "@/generated/prisma/client";
import { koSectionsOfRound, type KoGamesConfig } from "@/lib/knockout/round-games";
import type { PlannedRound, PlanResult } from "@/lib/pairing/round-generation/plan";
import { gameSectionFields, sectionsTotal, type MatchSection } from "./sections";

/** The plan with the section of every regular bracket game; the same plan when its matches have none. */
export function stampPlan(planned: PlanResult, tournament: KoGamesConfig & PhasesTournament, system: string): PlanResult {
  if (!planned.ok || (!tournament.matchSections && !tournament.koRoundSections && !tournament.roundPhases)) return planned;
  const { plan } = planned;
  // The first round of a bracket settles its depth, which the round keys count from.
  const koTotalRounds = typeof plan.data.koTotalRounds === "number" ? plan.data.koTotalRounds : tournament.koTotalRounds;
  const rounds = plan.rounds.map((round): PlannedRound => {
    const { fields } = round;
    const phase = phaseOfRound(tournament, { roundNumber: round.roundNumber, pairingSystem: system, koRoundIndex: fields.koRoundIndex });
    if (phase) return { ...round, pairings: round.pairings.map((p) => (p.blackPlayerId === null ? p : { ...p, ...phaseGameFields(phase) })) };
    if (fields.koBracketType == null || fields.koTiebreakStage) return round;
    const sections = koSectionsOfRound({ ...tournament, koTotalRounds }, fields);
    if (!sections) return round;
    return {
      ...round,
      pairings: round.pairings.map((p) => (p.blackPlayerId === null ? p : { ...p, ...gameSectionFields(sections, p.koMatchNumber ?? 1) })),
      teamMatches: round.teamMatches.map((m) => (m.awayTeamId === null ? m : { ...m, ...gameSectionFields(sections, m.koMatchNumber ?? 1) })),
    };
  });
  return { ok: true, plan: { ...plan, rounds } };
}

/** Writes the sections onto a paired round's games; null clears them. */
export async function stampRoundSections(
  tx: Pick<Prisma.TransactionClient, "pairing" | "teamPairing">,
  roundId: string,
  sections: readonly MatchSection[] | null,
  team: boolean,
): Promise<void> {
  const write = (koMatchNumber: number | undefined, data: ReturnType<typeof gameSectionFields>) =>
    team
      ? tx.teamPairing.updateMany({ where: { roundId, koMatchNumber, awayTeamId: { not: null } }, data })
      : tx.pairing.updateMany({ where: { roundId, koMatchNumber, blackPlayerId: { not: null } }, data });
  if (!sections) {
    await write(undefined, gameSectionFields(null, 1));
    return;
  }
  for (let n = 1; n <= sectionsTotal(sections); n++) await write(n, gameSectionFields(sections, n));
}

/** Writes the format of the round's section (`Tournament.roundPhases`) onto its games; no statement without sections. */
export async function stampRoundPhase(tx: Pick<Prisma.TransactionClient, "pairing">, tournament: PhasesTournament, round: PhaseRound & { id: string }): Promise<void> {
  const phase = phaseOfRound(tournament, round);
  if (phase) await tx.pairing.updateMany({ where: { roundId: round.id, blackPlayerId: { not: null } }, data: phaseGameFields(phase) });
}

/** {@link stampRoundSections} by the tournament's own sections; no statement without any. */
export async function stampOwnSections(
  tx: Pick<Prisma.TransactionClient, "pairing" | "teamPairing">,
  tournament: KoGamesConfig & PhasesTournament,
  round: PhaseRound & { id: string; koBracketType?: string | null; koRoundIndex?: number | null; koTiebreakStage?: string | null },
  team: boolean,
): Promise<void> {
  if (!team) await stampRoundPhase(tx, tournament, round);
  if (round.koBracketType == null || round.koTiebreakStage) return;
  const sections = koSectionsOfRound(tournament, round);
  if (sections) await stampRoundSections(tx, round.id, sections, team);
}
