import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  buildOpponentHistory,
  generatePlacementRoundPairings,
  PlacementBracketError,
} from "@/lib/knockout";
import { loadStageContext } from "@/lib/stages/active-stage";
import {
  loadPlacementStageState,
  placementMatchLabels,
  PLACEMENT_BRACKET_TYPE,
} from "@/lib/stages/placement";
import { isStageError } from "@/lib/stages/types";
import { blockAnswer, koTiedAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import { koGamesOfRound } from "@/lib/knockout/round-games";
import { planBracketDecided, persistBracketDecided } from "./bracket-decided";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlanResult,
} from "./plan";

/**
 * ─── Placement bracket (Platzierungsbracket) ─────────────────────────
 *
 * Single-elimination in shape, but NOBODY is eliminated: winners take the
 * upper half of their current place range, losers the lower half, and after
 * `log2(bracketSize)` rounds every place 1..N is decided. The pure engine is
 * src/lib/knockout/placement-bracket.ts; the stage adapter that reconstructs
 * the round chain from the DB is src/lib/stages/placement.ts.
 *
 * Persisted exactly like a KO round — `koBracketType = "PLACEMENT"`,
 * `koRoundIndex`, `Pairing.koBracketSlot` / `koMatchNumber` — so labels are
 * DERIVED (`buildKoRoundLabel` + `buildPlacementLabel`), placement rounds
 * stay invisible to every `koBracketType: "WINNER"` query, and the existing
 * `/resolve-tied-match` endpoint works on a level placement match unchanged.
 */
export async function generatePlacementRound(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planPlacementRound(ctx);
  if (!planned.ok) return planned.response;
  return persistPlacementRound(ctx, planned.plan);
}

/** The placement plan: the next round's matches, or the decided bracket. Reads only. */
export async function planPlacementRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const {
    id,
    tournament,
    activeStage,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const { tc, tApi } = ctx.t;

  const stageCtx = await loadStageContext(tournament, activeStage);

  let placement;
  try {
    placement = await loadPlacementStageState(stageCtx);
  } catch (err) {
    if (err instanceof PlacementBracketError) {
      // Configuration refuses this field (`nonPow2: "REJECT"` on a
      // non-power-of-two roster, or fewer than two entrants).
      return refused(NextResponse.json(
        { code: `PLACEMENT_${err.code}`, error: tc(err.messageKey) },
        { status: 400 },
      ));
    }
    if (isStageError(err) && err.code === "TEAM_PLACEMENT_UNSUPPORTED") {
      return refused(blockAnswer(
        {
          code: "STAGE_ROSTER_UNUSABLE",
          legacyCode: "STAGE_TEAM_PLACEMENT_UNSUPPORTED",
          error: { ns: "stagesApi", key: "teamPlacementNotSupported" },
        },
        ctx.id,
        ctx.t,
      ));
    }
    if (isStageError(err) && err.code === "EMPTY_ROSTER") {
      return refused(blockAnswer(
        {
          code: "STAGE_ROSTER_UNUSABLE",
          legacyCode: "STAGE_EMPTY_ROSTER",
          error: { ns: "stagesApi", key: "stageEmptyRoster" },
        },
        ctx.id,
        ctx.t,
      ));
    }
    throw err;
  }

  if (placement.complete) {
    // Every place is decided: that always completes the STAGE, and completes
    // the TOURNAMENT only when this stage is the pipeline's last one — the same
    // semantics as a decided knockout bracket.
    return planBracketDecided(ctx);
  }

  if (placement.tiedMatches.length > 0) {
    // A level match cannot be advanced past: which half of the place range each
    // player drops into is undecided, so every later place would be corrupted.
    // Same wire shape as the KO tied-match response, so the existing
    // resolve-tied-match UI handles it unchanged.
    return refused(koTiedAnswer(ctx, {
      roundNumber: placement.tiedMatches[0].roundNumber,
      tiedMatches: placement.tiedMatches.map((m) => ({
        slotNumber: m.slotNumber,
        whitePlayerId: m.whitePlayerId,
        blackPlayerId: m.blackPlayerId,
      })),
    }));
  }

  const placementRound = placement.nextRound;
  if (!placementRound) {
    // A round exists but is not COMPLETED. The generic "previous round not
    // finished" guard normally catches this first; this is the backstop.
    return refused(NextResponse.json(
      { error: tApi("noResultsToAdvance") },
      { status: 400 },
    ));
  }

  // Colours balance WITHIN the placement stage only — a qualifier's games are a
  // different competition, exactly as for a KO stage's bracket.
  const priorPlacementPairings = await db.pairing.findMany({
    where: {
      round: { tournamentId: id, stageId: activeStage.id },
      blackPlayerId: { not: null },
    },
    select: { whitePlayerId: true, blackPlayerId: true },
  });
  const placementRoundPairings = generatePlacementRoundPairings(
    placementRound,
    koGamesOfRound(tournament, { koBracketType: PLACEMENT_BRACKET_TYPE }),
    buildOpponentHistory(priorPlacementPairings),
  );

  const round = plannedRound(
    nextRoundNumber,
    { koBracketType: PLACEMENT_BRACKET_TYPE, koRoundIndex: placementRound.roundIndex },
    placementRoundPairings.matches.map((match) => ({
      boardNumber: match.boardNumber,
      whitePlayerId: match.whitePlayerId,
      // A bye row (`blackPlayerId === null`) is how a padded bracket's
      // phantom pair is recorded; the engine resolves it as a win without
      // needing a result.
      blackPlayerId: match.blackPlayerId,
      result: match.blackPlayerId ? "NOT_PLAYED" : byeResult,
      koBracketSlot: match.slotNumber,
      koMatchNumber: match.matchNumber,
    })),
  );
  return makePlan("placement", "advance", nextRoundNumber, [round], {
    roundIndex: placementRound.roundIndex,
    totalRounds: placement.totalRounds,
    bracketSize: placement.bracketSize,
    playerCount: placement.playerCount,
    // Structured, translation-free place-range labels per match — the
    // display layer renders them via `buildPlacementLabel`.
    labels: JSON.parse(JSON.stringify(placementMatchLabels(placementRound))),
  });
}

/** Write a placement plan (or complete the decided bracket). */
export async function persistPlacementRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  if (plan.generator === "complete-bracket") return persistBracketDecided(ctx);
  const { activeStage } = ctx;

  const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
    placeholder: { kind: "discardLeftover" },
    // Placement stages keep `rounds = 0` (derived from the bracket, like KO),
    // so only the status flips. `koTotalRounds` is deliberately NOT written:
    // it is the KO bracket's length and the placement length is re-derived
    // from the roster every time (`placementBracketSize`).
    tournamentStep: { kind: "start" },
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "all",
    audit: {
      meta: {
        mode: "placement-bracket",
        roundIndex: plan.data.roundIndex as number,
        totalRounds: plan.data.totalRounds as number,
        stageId: activeStage.id,
      },
      // Difference to verify (entropy round 2): no startingOrder — kept: this generator creates round 1 only when every round of the qualifying stage was deleted after its transition; the rounds POST's fallback (auditStartingOrderOverride) records a forced start then (invariants.test.ts).
      startingOrder: false,
    },
  });
  const createdRound = persisted.rounds[0];
  return NextResponse.json(
    {
      id: createdRound.id,
      roundNumber: createdRound.roundNumber,
      status: createdRound.status,
      koBracketType: createdRound.koBracketType,
      koRoundIndex: createdRound.koRoundIndex,
      placement: {
        roundIndex: plan.data.roundIndex,
        totalRounds: plan.data.totalRounds,
        bracketSize: plan.data.bracketSize,
        playerCount: plan.data.playerCount,
        labels: plan.data.labels,
      },
    },
    { status: 201 },
  );
}
