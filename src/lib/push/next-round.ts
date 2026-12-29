/**
 * The next round of a schedule written in one go
 * (docs/plans/web-push-notifications.md §3).
 *
 * A round robin, a team round robin, the WAM group phase and a playoff round
 * robin create every round at once; their creation pushes only the first one
 * (`fireRoundPublishedForList(…, { schedule: true })`). Each later round is
 * pushed as `paired` when the round before it completes: every result writer
 * that completes a round calls `fireNextRoundPaired` after its commit.
 *
 * Swiss and knockout rounds are generated (and pushed) one at a time, so the
 * next round of theirs does not exist yet, or — a final and its third-place
 * match — was pushed when it was created: neither is pushed here.
 *
 * Gated like every push (configured, tournament PUBLISHED, no test copy), and
 * nothing is read past one follow-existence check when nobody follows.
 */
import { db } from "@/lib/db";
import { isBracketRound } from "@/lib/results/round-system";
import { isRoundRobinSystem, isSystem, isTournamentType, STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";
import { pushEnabled } from "./config";
import { notifyRoundPush } from "./notify-round";
import type { SendPushDeps } from "./send";
import { offlineRoundCompleted } from "@/lib/offline/round-completed";

/** Re-exported for the routes that wire the push: the completing-write check. */
export { roundCompletedBy } from "@/lib/results/round-status";

/** A round of a schedule written in one go: round robin (individual / team) or a WAM group round. */
function isScheduleRound(
  round: Parameters<typeof isBracketRound>[0] & { pairingSystem: string | null },
  stageSystem: string | null,
  tournamentType: string,
): boolean {
  if (isBracketRound({ ...round, stagePairingSystem: stageSystem }, tournamentType)) return false;
  const system =
    round.pairingSystem ??
    stageSystem ??
    (isTournamentType(tournamentType) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType] : null);
  return isRoundRobinSystem(system) || isSystem(system, "WAM");
}

/**
 * Pushes `paired` for the round after `completedRoundNumber` — the next round
 * by number that is not COMPLETED — when it is a schedule round, PAIRED, and
 * no game of it has a result yet (byes carry theirs from the start and do not
 * count). Anything else sends nothing.
 */
export async function notifyNextRoundPaired(
  tournamentId: string,
  completedRoundNumber: number,
  deps: SendPushDeps = {},
): Promise<void> {
  if (!pushEnabled()) return;
  const follow = await db.pushFollow.findFirst({ where: { tournamentId }, select: { id: true } });
  if (!follow) return;

  const next = await db.round.findFirst({
    where: { tournamentId, roundNumber: { gt: completedRoundNumber }, status: { not: "COMPLETED" } },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      status: true,
      pairingSystem: true,
      koRoundIndex: true,
      koTiebreakStage: true,
      koBracketType: true,
      wamPhase: true,
      stage: { select: { pairingSystem: true } },
      tournament: { select: { type: true } },
    },
  });
  if (!next || next.status !== "PAIRED") return;
  if (!isScheduleRound(next, next.stage?.pairingSystem ?? null, next.tournament.type)) return;

  const played = { result: { not: "NOT_PLAYED" as const }, blackPlayerId: { not: null } };
  const [games, boards] = await Promise.all([
    db.pairing.count({ where: { roundId: next.id, ...played } }),
    db.boardPairing.count({ where: { teamPairing: { roundId: next.id }, ...played } }),
  ]);
  if (games + boards > 0) return;

  await notifyRoundPush(next.id, "paired", deps);
}

/** Fire-and-forget `notifyNextRoundPaired`, after the completing write committed. Never throws. */
export function fireNextRoundPaired(tournamentId: string, completedRoundNumber: number): void {
  // Offline profile: push the tournament to openpairing.org (no-op elsewhere).
  offlineRoundCompleted(tournamentId);
  notifyNextRoundPaired(tournamentId, completedRoundNumber).catch((err) => {
    console.error("[push] next-round notification failed for tournament", tournamentId, err);
  });
}
