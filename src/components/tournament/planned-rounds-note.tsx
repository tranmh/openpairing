import { getTranslations } from "next-intl/server";
import { loadPlannedRounds } from "@/lib/load-planned-rounds";

/** Before round 1: how many rounds the tournament will have with today's field. */
export async function PlannedRoundsNote({ tournamentId }: { tournamentId: string }) {
  const planned = await loadPlannedRounds(tournamentId);
  if (!planned) return null;
  const t = await getTranslations("tournament");
  return (
    <p data-testid="planned-rounds" style={{ fontSize: "0.875rem", margin: 0 }}>
      {planned.cycles > 1
        ? t("plannedRoundsCycles", { rounds: planned.rounds, cycles: planned.cycles, perCycle: planned.rounds / planned.cycles })
        : t("plannedRounds", { rounds: planned.rounds })}
    </p>
  );
}
