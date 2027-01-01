import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generateWamPairings, type WamGroupForPairing } from "@/lib/wam/pairing";
import { generatorRefusalBlock } from "@/lib/blocks/generation";
import { blockAnswer, refusalAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlanResult,
} from "./plan";
import { compareWamGroupNames } from "@/lib/wam/group-order";

/**
 * WAM (Wiener Ausgleichs-Modus): round-robin within groups. The whole group
 * phase is materialized in one transaction, and `Tournament.rounds` is set to
 * the generated group-phase length.
 */
export async function generateWamRounds(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planWamRounds(ctx);
  if (!planned.ok) return planned.response;
  return persistWamRounds(ctx, planned.plan);
}

/** The WAM plan: every round of the group phase. Reads only. */
export async function planWamRounds(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, nextRoundNumber, byeResult } = ctx;

  // A second request (nextRoundNumber !== 1) never gets here: the prelude's
  // readiness guards answer SCHEDULE_ALREADY_GENERATED.

  // Load active players with group assignments
  const players = await db.player.findMany({
    where: { tournamentId: id, active: true },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      group: true,
    },
  });

  const grouped = groupsToPair(ctx, players);
  if ("refusal" in grouped) return grouped.refusal;

  // Build input for WAM pairing generator
  const wamGroups: WamGroupForPairing[] = grouped.groups.map(({ name, playerIds }) => ({
    id: name,
    name,
    members: playerIds.map((playerId, i) => ({ playerId, positionInGroup: i + 1 })),
  }));

  const { rounds: wamRounds, maxRounds } = generateWamPairings(wamGroups);

  if (maxRounds === 0) {
    return refused(refusalAnswer(ctx, "wamGroupsHaveNoMembers"));
  }

  const rounds = wamRounds.map((wamRound) =>
    plannedRound(
      wamRound.roundNumber,
      { wamPhase: "GROUP" },
      wamRound.pairings.map((pairing) => ({
        boardNumber: pairing.boardNumber,
        whitePlayerId: pairing.whitePlayerId,
        blackPlayerId: pairing.blackPlayerId,
        result: pairing.blackPlayerId === null ? byeResult : "NOT_PLAYED",
      })),
    ),
  );
  return makePlan("wam", "groups", nextRoundNumber, rounds, { maxRounds });
}

/** The groups of the active players in the WAM group order, or why they cannot be paired. */
export function groupsToPair(
  ctx: RoundGenerationContext,
  players: readonly { id: string; group: string | null }[],
): { groups: { name: string; playerIds: string[] }[] } | { refusal: PlanResult } {
  const { id } = ctx;
  const groupMap = new Map<string, string[]>();
  for (const p of players) {
    if (!p.group) {
      return { refusal: refused(refusalAnswer(ctx, "wamPlayersNeedGroup")) };
    }
    groupMap.set(p.group, [...(groupMap.get(p.group) ?? []), p.id]);
  }

  if (groupMap.size === 0) {
    return { refusal: refused(refusalAnswer(ctx, "wamNoGroupsFound")) };
  }

  // A group of one player has no game: its round robin cannot be built
  // (altbach-day FINDING-29 — an arbiter's typo, or the rest of the group
  // withdrawn). Explained, naming the group.
  const lonely = [...groupMap.entries()]
    .filter(([, members]) => members.length === 1)
    .map(([name]) => name)
    .sort(compareWamGroupNames);
  if (lonely.length > 0) {
    const params = { groups: lonely.join(", "), count: lonely.length };
    // GROUPS_INCOMPLETE's reason speaks of missing groups: the detail names
    // the group of one.
    return {
      refusal: refused(
        blockAnswer(
          { ...generatorRefusalBlock("wamGroupTooSmall", params), detail: ctx.t.tApi("wamGroupTooSmall", params) },
          id,
          ctx.t,
        ),
      ),
    };
  }

  return {
    groups: [...groupMap.entries()].sort(([a], [b]) => compareWamGroupNames(a, b)).map(([name, playerIds]) => ({ name, playerIds })),
  };
}

/** Write a WAM plan: the group phase, `Tournament.rounds` = its length, the start. */
export async function persistWamRounds(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const maxRounds = plan.data.maxRounds as number;

  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    // `Tournament.rounds` = the group-phase length, whatever the stage count.
    tournamentStep: { kind: "schedule", set: { rounds: maxRounds } },
    // Stage mirror: activate + adopt the generated group-phase length.
    stageRounds: maxRounds,
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "schedule",
    audit: { meta: undefined, startingOrder: true },
  });
  return NextResponse.json(
    persisted.rounds.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      status: r.status,
    })),
    { status: 201 }
  );
}
