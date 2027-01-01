import { useLocale, useTranslations } from "next-intl";
import { useGameFormat, weightText } from "@/components/match-format/game-format";
import { phaseIndexOf, phaseOfRound, phaseRanges, roundPhasesOf, type PhaseRange, type PhaseRound, type PhasesTournament, type RoundPhases } from "@/lib/round-phases/phases";

/** "Rounds 1–5", "Round 6". */
export function usePhaseRounds(): (range: Pick<PhaseRange, "from" | "to">) => string {
  const t = useTranslations("roundPhases");
  return ({ from, to }) => (from === to ? t("rangeOne", { from }) : t("range", { from, to }));
}

/** "Rounds 1–5: Rapid 15+10 ×2 · Rounds 6–10: Blitz 3+2"; `total`: the rounds of the stage. */
export function PhaseRanges({ phases, total }: { phases: RoundPhases; total?: number }) {
  const rounds = usePhaseRounds();
  const label = useGameFormat();
  return <>{phaseRanges(phases, total).map((p) => `${rounds(p)}: ${label(p, true)}`).join(" · ")}</>;
}

/** The heading of a section's table: "Rapid 15+10 · Rounds 1–5 · ×2". */
export function PhaseTitle({ range }: { range: PhaseRange }) {
  const rounds = usePhaseRounds();
  const label = useGameFormat();
  const locale = useLocale();
  return <>{[label({ ...range, weight: null }, true), rounds(range), weightText(range.weight, locale) || "×1"].join(" · ")}</>;
}

/** Beside a round: its section, "Rapid 15+10 · Rounds 1–5 · ×2"; nothing without sections. */
export function RoundPhaseNote({ tournament, round }: { tournament: PhasesTournament & { rounds?: number }; round: PhaseRound | null | undefined }) {
  const phases = roundPhasesOf(tournament);
  if (!phases || !round || !phaseOfRound(tournament, round)) return null;
  return (
    <p data-testid="round-phase" style={{ margin: "0 0 10px", fontSize: "0.875rem", fontWeight: 600 }}>
      <PhaseTitle range={phaseRanges(phases, tournament.rounds)[phaseIndexOf(phases, round.roundNumber)]} />
    </p>
  );
}

/** Above the overall table: the factor each section counts with. */
export function PhaseOverallNote({ phases }: { phases: RoundPhases | null }) {
  const t = useTranslations("roundPhases");
  const tf = useTranslations("matchFormat");
  const locale = useLocale();
  if (!phases) return null;
  return (
    <p data-testid="phase-overall-note" style={{ margin: "0 0 10px", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
      {t("overallHint", { formats: phases.sections.map((p) => `${tf(p.format)} ${weightText(p.weight, locale) || "×1"}`).join(", ") })}
    </p>
  );
}
