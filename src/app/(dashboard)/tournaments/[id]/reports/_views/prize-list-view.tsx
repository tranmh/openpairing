import { getTranslations } from "next-intl/server";
import { PrizeListReport } from "@/components/reports/prize-list-report";
import type { ReportTournamentInfo } from "@/lib/reports/types";
import type { ReportStageRound } from "@/lib/reports/stage-scopes";
import { loadPrizeList, type PrizeListBasis } from "@/lib/reports/prize-list";

/** The note naming the ranking a pipeline's prizes follow; none for a classic tournament. */
async function basisNote(basis: PrizeListBasis): Promise<string | null> {
  if (basis.kind === "tournament") return null;
  const t = await getTranslations("prizeListReport");
  if (basis.kind === "final") return t("finalRanking", { count: basis.stageCount });
  if (basis.kind === "grouped") return t(basis.decided ? "groupsFinal" : "groupsPreliminary");
  if (basis.kind === "preliminaryGrouped") {
    return t("preliminaryGrouped", { stage: basis.stageName, final: basis.finalStageName });
  }
  return basis.stageName
    ? t("preliminary", { stage: basis.stageName, final: basis.finalStageName })
    : t("preliminaryNoTable", { final: basis.finalStageName });
}

export async function PrizeListView({
  tournamentId,
  tournament: tournamentInfo,
  prizeCurrency,
  prizeSplitMethod,
  prizeDoublePrizes,
  prizeRounding,
  rounds,
}: {
  tournamentId: string;
  tournament: ReportTournamentInfo;
  prizeCurrency: string;
  prizeSplitMethod: string;
  /** D6.3; absent = NONE. */
  prizeDoublePrizes?: string;
  /** D6.2; absent = CENT. */
  prizeRounding?: string;
  /** The tournament's rounds: a pipeline awards from its final ranking (src/lib/reports/prize-list.ts). */
  rounds: readonly ReportStageRound[];
}) {
  const list = await loadPrizeList(tournamentId, tournamentInfo, {
    prizeCurrency,
    prizeSplitMethod,
    prizeDoublePrizes,
    prizeRounding,
    rounds,
  });
  const note = await basisNote(list.basis);

  return (
    <PrizeListReport
      tournament={list.header}
      entries={list.entries.map((entry) => ({ ...entry, playerName: entry.name }))}
      splitMethod={prizeSplitMethod}
      note={note}
      groups={list.groups}
      categoryEntries={list.categoryEntries.map((entry) => ({ ...entry, playerName: entry.name }))}
      categoryNotAwarded={list.categoryNotAwarded}
      doublePrizes={prizeDoublePrizes}
      rounding={prizeRounding}
      leagueNotes={list.leagueNotes}
    />
  );
}
