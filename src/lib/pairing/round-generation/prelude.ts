import { NextResponse } from "next/server";
import type { PairingEngineType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { createAutoBackup } from "@/lib/backup";
import { acknowledgedBlocks, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { explainGenerationBlockers, unratedLotteryNotApplicableBlock } from "@/lib/blocks/generation";
import { getByeResult } from "@/lib/pairing/converter";
import { allocatedByeResult } from "@/lib/encounter/pairing-input";
import { notifyErrorResponse } from "@/lib/api-error";
import { previewActiveStage, resolveOrCreateActiveStage } from "@/lib/stages/ensure-stage";
import { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import { loadParticipantField, loadWithdrawnTeamIds } from "@/lib/stages/stage-status";
import { blockAnswer } from "./block-answer";
import type { BlockInstance } from "@/lib/blocks/response";
import type {
  RoundGenerationContext,
  RoundGenerationSession,
  RoundTranslators,
  StartingOrderOverride,
} from "./context";
import { loadGenerationState } from "./generation-state";
import { BLOCK_OVERRIDE_BACKUP_TRIGGER, simulateGenerationOverrides, type OverrideStep } from "./overrides";
import { loadFixedBoards } from "./seat-plan";
import { applyUnratedLottery } from "./unrated-lottery";
import { parseBracketSide } from "./manual";
import { isSwissSystem, isSystem, isTeamTournament, isTournamentType } from "@/lib/tournament-types";

/** route() label of the only caller; keys the admin alert of the 5xx answers built here. */
const ROUTE_LABEL = "POST /api/tournaments/[id]/rounds";

/**
 * Either an early response (a guard refused generation) or the context every
 * per-type generator runs against.
 */
export type PreparedRoundGeneration =
  | {
      response: NextResponse;
      /** Every guard's block (empty when the refusal came before or outside them). */
      blockers?: BlockInstance[];
      acks?: ReadonlySet<string>;
    }
  | { ctx: RoundGenerationContext; blockers: BlockInstance[]; acks: ReadonlySet<string> };

/**
 * `generate`: the prelude of POST /rounds as it has always run (it may heal
 * or create the implicit stage, takes the auto-backup and applies the
 * acknowledged blocks). `preview`: the same guards and the same context
 * without a single write — the read-only stage lookup, no backup, the
 * acknowledged blocks only simulated (docs/plans/arbiter-flexibility.md,
 * Phase 5).
 */
export type PreludeMode = "generate" | "preview";

/**
 * The shared prelude of POST /api/tournaments/[id]/rounds: load the tournament,
 * run every guard that applies to all seven tournament types, resolve the
 * active stage, and derive the pipeline flags + next round number.
 *
 * Query order is load-bearing — the route's tests assert on it — so nothing here
 * may be reordered, batched, or made lazy. The reads behind the guards live in
 * `loadGenerationState` (generation-state.ts), the guards themselves in
 * `explainGenerationBlockers` (src/lib/blocks/generation.ts), the same function
 * the readiness panel (GET …/rounds/next/readiness) answers from, so the panel
 * and this route cannot disagree. Every guard is evaluated before any refusal,
 * and the request answers the first block it has not acknowledged (a class-ii
 * block before a class-i one: docs/plans/arbiter-flexibility.md).
 */
export async function prepareRoundGeneration(args: {
  request: Request;
  id: string;
  session: RoundGenerationSession;
  t: RoundTranslators;
  mode?: PreludeMode;
  /** The request body when the caller already read it (a body can be read once). */
  body?: unknown;
}): Promise<PreparedRoundGeneration> {
  const { request, id, session, t } = args;
  const preview = args.mode === "preview";
  const { tc, tApi, tE, tStages } = t;

  const requestUrl = new URL(request.url);
  // Round-1 lottery for fields with unrated players: shuffle the starting
  // list, switch unratedHandling to SORT_TO_END, then pair normally. The
  // shuffled list would trip the pre-R1 sort check, so the flag implies
  // `force`. See docs/plans/unrated-lottery-round-one.md.
  const unratedLottery = requestUrl.searchParams.get("unratedLottery") === "1";
  // Hand-made round (docs/plans/arbiter-flexibility.md, Phase 2): skip the
  // pairing engine and create a round the arbiter pairs by hand, for every
  // tournament type (manual.ts). Used whenever automatic generation cannot go
  // on — no legal pairing, a finished schedule, an unresolved bracket.
  const manual = requestUrl.searchParams.get("manual") === "1";
  const manualBracketSide = parseBracketSide(requestUrl.searchParams.get("bracket"));
  // Acknowledged blocks: `acknowledge[]` in the (optional) JSON body or
  // `?ack=`; `?force=1` is the legacy spelling of the sort-check one.
  const acks = parseAcknowledgements({
    searchParams: requestUrl.searchParams,
    body: "body" in args ? args.body : await readOptionalJson(request),
  });
  const force = acks.has("PARTICIPANTS_NOT_SORTED") || unratedLottery;
  // One-shot pairing-engine override for this generation only: the "try the
  // other pairing program" workaround of an engine failure (Swiss systems).
  const engineParam = requestUrl.searchParams.get("engine");
  const engineOverride = isPairingEngine(engineParam) ? engineParam : null;

  const tournament = await db.tournament.findUnique({
    where: { id },
  });
  if (!tournament) {
    return {
      response: NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      ),
    };
  }
  if (!isTournamentType(tournament.type)) {
    return {
      response: NextResponse.json(
        { error: tApi("unsupportedTournamentType") },
        { status: 400 }
      ),
    };
  }

  // ─── Readiness: the guards every tournament type passes ──────────────
  // Rounds belong to a Stage (docs/plans/multi-stage-pipeline.md). A classic
  // tournament has exactly one whose `pairingSystem` equals `tournament.type`
  // 1:1 — so dispatching on `activeStage.pairingSystem` is behavior-identical
  // for classic tournaments and already correct for a pipeline. The mirror is
  // maintained: `convertType` rewrites the implicit stage, and
  // `resolveOrCreateActiveStage` heals a not-yet-started tournament whose
  // stage still carries the pre-conversion system and materializes a missing
  // implicit stage (copy, split, restore, import, pre-backfill dumps).
  const facts = await loadGenerationState(tournament, {
    // The preview writes nothing: the readiness panel's read-only lookup
    // (an implicit stage still to be created or healed is answered as it
    // would be after the heal, without the write).
    resolveStage: (tm) => (preview ? previewActiveStage(tm) : resolveOrCreateActiveStage(tm)),
    runSortCheck: !unratedLottery,
    manual,
  });
  if ("fatal" in facts) {
    // A broken pipeline invariant, not a block. The route returns this
    // response as-is, so the 5xx alerts here, keeping its { code, error } body.
    const { fatal: err, status } = facts;
    if (status >= 500) notifyErrorResponse(status, { route: ROUTE_LABEL, error: err });
    return {
      response: NextResponse.json(
        {
          code: `STAGE_${err.code}`,
          error:
            err.code === "NO_STAGES"
              ? tStages("tournamentHasNoStage")
              : tc("internalServerError"),
        },
        { status },
      ),
    };
  }

  // The request's side of the guards: an accepted sort block (FIDE mode
  // refuses it) and the round-1 lottery without ratings.
  const lotteryState =
    unratedLottery && facts.stage
      ? {
          applicable:
            isSwissSystem(facts.stage.stageSystem) &&
            facts.state.nextRoundNumber === 1 &&
            tournament.unratedHandling === "ESTIMATE_REQUIRED",
          fideModeActive: tournament.fideMode === "ACTIVE",
        }
      : null;
  const blockers = explainGenerationBlockers({
    ...facts.state,
    sortAcknowledged: force,
    unratedLottery: lotteryState,
  });
  const refusal = pickBlockToAnswer(blockers, acks);
  if (refusal) return { response: blockAnswer(refusal, id, t), blockers, acks };
  // No stage means a stage block, which is never acknowledged (above).
  const stage = facts.stage!;
  const {
    stageSystem,
    isMultiStage,
    nextStageAfterActive,
    isPlayoffRoundRobin,
    isKnockout,
    groupKnockout,
    isPlacement,
    rrMode,
    stageGroups,
    sortScope,
    sortViolations,
    predecessorRoundId,
  } = stage;
  const { nextRoundNumber } = facts.state;

  const tournamentRoundsSync = (totalRounds: number) =>
    isMultiStage ? {} : { rounds: totalRounds };

  // The unrated-lottery guards (only a Swiss system, only round 1, only while
  // the blocking ESTIMATE_REQUIRED policy is in effect; never under FIDE mode,
  // C.04.2 §2.1 wants an estimated rating per player) and FIDE mode's refusal
  // of an unsorted Swiss start are explained blocks of
  // `explainGenerationBlockers` above (UNRATED_LOTTERY_NOT_APPLICABLE,
  // FIDE_UNRATED_LOTTERY, FIDE_UNSORTED_START): answered before the
  // auto-backup, reported by the preview and the readiness panel alike.
  //
  // An acknowledged unsorted start ("continue anyway") is never silent: it is
  // recorded in the audit log once the round exists. The unrated lottery is
  // exempt — it shuffles on purpose (the sort check did not run) and writes
  // its own audit entry. See docs/plans/pre-r1-sort-transparency.md.
  let startingOrderOverride: StartingOrderOverride | null = null;
  if (sortViolations && force) {
    startingOrderOverride = {
      criterion: tournament.sortingDisplay,
      fideRatingType: tournament.fideRatingType,
      fideRelevant: sortScope.fideRelevant,
      violations: sortViolations,
    };
  }

  // The auto-backup comes after the last refusing guard of the prelude, so a
  // refused click (round limit, sort check, lottery misuse, …) never leaves a
  // backup behind. Only the lottery's own "nothing to draw" answer below and
  // the generators' guards (engine failure, eligibility) still follow it: the
  // backup must precede the first write, and the lottery writes.
  //
  // Acknowledged blocks: their backup (trigger BLOCK_OVERRIDE) is the restore
  // point of this generation. Their writes and BLOCK_OVERRIDDEN entries are
  // only computed here (the generator plans against that state) and written
  // inside the round-creating transaction (`writeAcceptedOverrides`), so a
  // generator that refuses leaves the tournament as it was.
  let effectiveTournament = tournament;
  let activeStage = stage.activeStage;
  let acceptedOverrides: OverrideStep[] = [];
  const overrides = acknowledgedBlocks(blockers, acks);
  if (preview) {
    // The lottery shuffles the starting list (a write, and a draw the commit
    // could not repeat): it is drawn when the round is created, not previewed.
    if (unratedLottery) {
      return {
        response: NextResponse.json(
          { code: "PREVIEW_UNRATED_LOTTERY", error: tApi("previewUnratedLottery") },
          { status: 400 },
        ),
        blockers,
        acks,
      };
    }
    // The state after accepting, without writing it.
    ({ tournament: effectiveTournament, activeStage } = simulateGenerationOverrides({
      tournament,
      activeStage,
      isMultiStage,
      overrides,
      nextRoundNumber: facts.state.nextRoundNumber,
    }));
  } else if (overrides.length > 0) {
    await createAutoBackup(id, BLOCK_OVERRIDE_BACKUP_TRIGGER);
    let steps: OverrideStep[];
    ({ tournament: effectiveTournament, activeStage, steps } = simulateGenerationOverrides({
      tournament,
      activeStage,
      isMultiStage,
      overrides,
      nextRoundNumber: facts.state.nextRoundNumber,
    }));
    acceptedOverrides = steps;
  } else {
    await createAutoBackup(id, "PAIRING_GENERATION");
  }

  // Tournament-DWZ snapshot is taken inside each round-creating
  // transaction (gated on nextRoundNumber === 1, using the `tx`). That
  // keeps the freeze atomic with the round it stamps — a preflight or
  // engine failure between here and the tx leaves atStart untouched.
  // See docs/plans/freeze-rating-at-tournament-start.md.

  // Apply the lottery AFTER the auto-backup (so a restore reverts ranks and
  // policy together) and BEFORE the generator loads its roster by startingRank.
  if (unratedLottery) {
    const outcome = await applyUnratedLottery({ tournament: effectiveTournament, session });
    // Nobody unrated to draw: the same explained block, nothing written.
    if (!outcome.applied) return { response: blockAnswer(unratedLotteryNotApplicableBlock(), id, t) };
    effectiveTournament = { ...effectiveTournament, unratedHandling: "SORT_TO_END" };
  }

  // Per-stage Swiss overrides (pairingEngine/pairingAlgorithm/acceleration/
  // initialColor) win over the tournament columns for rounds generated into
  // this stage. Backfilled single-stage configs are `{}` → all undefined. The
  // one-shot `?engine=` wins over both.
  const stageSwissOverrides = {
    ...stageSwissOverridesFromConfig(activeStage.config),
    ...(engineOverride && isSwissSystem(stageSystem) ? { pairingEngine: engineOverride } : {}),
  };

  const byeResult = isSystem(stageSystem, "SWISS")
    ? allocatedByeResult(tournament)
    : getByeResult(tournament.pointsForBye);

  // Round 1: the participant ids before any generator builds its engine
  // input. A player move into or out of an unstarted tournament (re-point,
  // a moved-back row deleted, a copied row) creates no round row this
  // generation could meet; the round's Tournament step
  // (markStageActive) re-reads them under the Tournament-row lock and refuses
  // a changed set.
  // The withdrawn ones come with them (one statement): a withdrawal or a
  // reinstatement meanwhile refuses as well. From round 2 on only the
  // withdrawn ones are compared: a player reinstated while a later round was
  // generated would be left out of it (Altbach FINDING-13).
  const field = await loadParticipantField(db, id);
  const participantIds = nextRoundNumber === 1 ? field.ids : null;
  const withdrawnParticipantIds = field.withdrawn;
  // Team types: the withdrawn teams too, before any team generator loads its
  // entrants — a team reinstated meanwhile refuses at the Tournament step
  // (the team twin of FINDING-13).
  const withdrawnTeamIds = isTeamTournament(tournament.type) ? await loadWithdrawnTeamIds(db, id) : null;

  // The players' fixed boards (seat-plan.ts); a team seats by its lineup.
  const fixedBoards = isTeamTournament(tournament.type) ? new Map<string, number>() : await loadFixedBoards(id);

  return {
    ctx: {
      id,
      session,
      tournament: effectiveTournament,
      force,
      engineOverride,
      startingOrderOverride,
      manual,
      manualBracketSide,
      unratedLottery,
      acceptedOverrides,
      activeStage,
      stageSystem,
      stageSwissOverrides,
      isMultiStage,
      nextStageAfterActive,
      isPlayoffRoundRobin,
      isKnockout,
      groupKnockout,
      isPlacement,
      rrMode,
      stageGroups,
      tournamentRoundsSync,
      nextRoundNumber,
      participantIds,
      withdrawnParticipantIds,
      withdrawnTeamIds,
      predecessorRoundId,
      byeResult,
      fixedBoards,
      t,
    },
    blockers,
    acks,
  };
}

const PAIRING_ENGINES: readonly PairingEngineType[] = ["BBP_PAIRINGS", "JAVAFO"];

function isPairingEngine(value: string | null): value is PairingEngineType {
  return value !== null && (PAIRING_ENGINES as readonly string[]).includes(value);
}

/** The optional JSON body of the POST (acknowledgements); none or malformed → null. */
export async function readOptionalJson(request: Request): Promise<unknown> {
  if (typeof request.json !== "function") return null;
  try {
    return await request.json();
  } catch {
    return null;
  }
}
