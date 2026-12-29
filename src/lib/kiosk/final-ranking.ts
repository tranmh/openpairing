import { db } from "@/lib/db";
import { entrantKind } from "@/lib/tournament-types";
import { computeFinalRanking } from "@/lib/stages/final-ranking";
import { getStageEngine } from "@/lib/stages/registry";
import { isStageError } from "@/lib/stages/types";
import { slotEntrantIds } from "@/lib/stages/slot-entrant";
import type { KioskFinalRankingRow } from "./types";
import type { KioskStageResolution } from "./stage-pipeline";

/**
 * The combined Endstand, but ONLY when the pipeline's terminal stage is COMPLETED.
 * Returns `null` otherwise — a kiosk must never publish a provisional table as the
 * final result, so "not yet" has to be indistinguishable from "no pipeline".
 *
 * Fail-soft per stage, exactly like `loadFinalRanking`: a stage whose ranking cannot
 * be computed (a reverted transition) contributes nothing rather than taking
 * the whole screen down.
 */
export async function loadKioskFinalRanking(
  tournamentId: string,
  resolution: KioskStageResolution,
): Promise<KioskFinalRankingRow[] | null> {
  if (!resolution.multiStage) return null;
  const terminal = resolution.stages[resolution.stages.length - 1];
  if (!terminal || terminal.status !== "COMPLETED") return null;

  const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return null;

  const kind = entrantKind(resolution.stages[0].pairingSystem);
  const stageRows = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
  });

  const built = [];
  for (const stage of stageRows) {
    const slots = await db.stageSlot.findMany({
      where: { stageId: stage.id },
      orderBy: { seed: "asc" },
    });
    const groups = await db.stageGroup.findMany({
      where: { stageId: stage.id },
      orderBy: { index: "asc" },
    });
    let ranking: Awaited<ReturnType<ReturnType<typeof getStageEngine>["rankStage"]>> = [];
    try {
      ranking = await getStageEngine(stage.pairingSystem).rankStage({
        tournament,
        stage,
        slots,
        groups,
        db,
        // The kiosk is public: a captain result the division holds back
        // decides no knockout match (team leagues, Phase 6 item 7).
        publicView: true,
      });
    } catch (err) {
      if (!isStageError(err)) throw err;
    }
    built.push({
      id: stage.id,
      index: stage.index,
      name: stage.name,
      pairingSystem: stage.pairingSystem,
      status: stage.status,
      isPlayoff: stage.isPlayoff,
      parentStageId: stage.parentStageId,
      ranking,
      roster: slotEntrantIds(slots, kind),
    });
  }

  const final = computeFinalRanking({ kind, stages: built });
  if (final.status !== "FINAL") return null;

  const names =
    kind === "team"
      ? new Map(
          (
            await db.team.findMany({
              where: { tournamentId },
              select: { id: true, name: true },
            })
          ).map((team) => [team.id, team.name]),
        )
      : new Map(
          (
            await db.player.findMany({
              where: { tournamentId },
              select: { id: true, name: true },
            })
          ).map((player) => [player.id, player.name]),
        );

  return final.entries.map((entry) => ({
    rank: entry.rank,
    entrantId: entry.entrantId,
    name: names.get(entry.entrantId) ?? entry.entrantId,
    exitStageName: entry.exitStageName,
  }));
}
