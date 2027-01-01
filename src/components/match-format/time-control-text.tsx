import { roundPhasesOf } from "@/lib/round-phases/phases";
import { PhaseRanges } from "@/components/round-phases/phase-ranges";
import { readSections } from "@/lib/match-format/sections";
import { useSectionsText } from "./game-format";

/**
 * The time control of a tournament in one line: its sections where a match
 * has several ("1 Rapid 15+10 ×2, 2 Blitz 3+2"), else `children`, as before.
 */
export function TimeControlText({
  tournament,
  children,
}: {
  tournament: { matchSections?: string | null; encounterSections?: string | null; type?: string | null; roundPhases?: string | null; rounds?: number };
  children: React.ReactNode;
}) {
  const text = useSectionsText();
  const sections = readSections(tournament.matchSections ?? null) ?? readSections(tournament.encounterSections ?? null);
  const phases = roundPhasesOf(tournament);
  if (phases) return <PhaseRanges phases={phases} total={tournament.rounds} />;
  return <>{sections ? text(sections) : children}</>;
}
