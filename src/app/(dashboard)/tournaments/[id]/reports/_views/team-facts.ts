import { matchFactsLine, type MatchFactColumns } from "@/lib/league/match-facts";
import { resolveMatchFacts } from "@/lib/league/match-facts-load";

type FactsRow = MatchFactColumns & { id: string; homeTeam: { leagueClubId: string | null } | null };

/**
 * A round's team matches with their date / venue line (team leagues,
 * Phase 3) — the same line as the Excel sheets. An individual round, or no
 * round, reads nothing.
 */
export async function teamMatchesWithFacts<M extends FactsRow>(
  tournamentId: string,
  isTeam: boolean,
  round: { roundNumber: number; teamPairings: M[] } | undefined,
): Promise<(M & { factsLine: string | null })[]> {
  const matches = round?.teamPairings ?? [];
  if (!isTeam || matches.length === 0) return matches.map((m) => ({ ...m, factsLine: null }));
  const facts = await resolveMatchFacts(
    tournamentId,
    matches.map((m) => ({ ...m, roundNumber: round!.roundNumber, homeClubId: m.homeTeam?.leagueClubId ?? null })),
  );
  return matches.map((m) => ({ ...m, factsLine: matchFactsLine(facts.get(m.id)) }));
}
