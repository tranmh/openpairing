import { getTranslations } from "next-intl/server";
import type {
  PairingEngineType,
  Stage,
  StageGroup,
  StagePairingSystem,
  Tournament,
} from "@/generated/prisma/client";
import type { userActor } from "@/lib/audit";
import type { Translate } from "@/lib/blocks/response";
import type { getByeResult } from "@/lib/pairing/converter";
import type { FixedBoards } from "@/lib/pairing/boards";
import type { PairingOrderViolations } from "@/lib/pairing/preflight-sort-check";
import type { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import type { GenerationTarget } from "@/lib/stages/stage-status";
import type { OverrideStep } from "./overrides";

/** The session shape the audit actor needs — whatever `requireTournamentAccess` hands back. */
export type RoundGenerationSession = Parameters<typeof userActor>[0];

/**
 * The seven translation namespaces POST /rounds resolves up front. Loaded in one
 * place so every generator receives exactly the same set, and sequentially (not
 * via `Promise.all`) to keep the call order the route always had.
 */
export async function loadRoundTranslators() {
  const tc = await getTranslations("common");
  const tp = await getTranslations("pairing");
  const tsd = await getTranslations("sortingDisplay");
  const tApi = await getTranslations("tournamentApi");
  const tE = await getTranslations("apiError");
  const tStages = await getTranslations("stagesApi");
  const tBlocks = await getTranslations("blocks");
  return { tc, tp, tsd, tApi, tE, tStages, tBlocks };
}

export type RoundTranslators = Awaited<ReturnType<typeof loadRoundTranslators>>;

type LooseTranslator = (key: string, params?: Record<string, string | number>) => string;

/**
 * The `translate(ns, key, params)` of `blockBody` (src/lib/blocks/response.ts)
 * over the route's translators: an explained block names its legacy message
 * in one of these namespaces and its reason / workarounds in `blocks`.
 */
export function translatorFor(t: RoundTranslators): Translate {
  const byNs: Record<string, LooseTranslator> = {
    common: t.tc as unknown as LooseTranslator,
    pairing: t.tp as unknown as LooseTranslator,
    tournamentApi: t.tApi as unknown as LooseTranslator,
    apiError: t.tE as unknown as LooseTranslator,
    stagesApi: t.tStages as unknown as LooseTranslator,
    blocks: t.tBlocks as unknown as LooseTranslator,
  };
  return (ns, key, params) => {
    const translate = byNs[ns];
    if (!translate) throw new Error(`translatorFor: namespace ${ns} is not loaded`);
    return translate(key, params);
  };
}

/** A forced round-1 generation over a starting order that failed the sort check. */
export type StartingOrderOverride = {
  /** `Tournament.sortingDisplay` the order was checked against. */
  criterion: string;
  /** For the criterion label in the Activity tab (Rapid/Blitz flavour). */
  fideRatingType?: string;
  /** Swiss: the unsorted start breaks FIDE conformity. */
  fideRelevant: boolean;
  violations: PairingOrderViolations;
  /**
   * Set by `auditRoundGenerated` once the override was attached to the
   * round-1 ROUND_GENERATED entry; the route only writes its fallback row
   * (for generator paths with no such entry) when this is still unset.
   */
  recorded?: boolean;
};

/**
 * Everything the POST /rounds prelude establishes before a tournament-type
 * branch runs: the loaded tournament, the resolved stage and the derived
 * pipeline flags, the next round number, and the translators.
 *
 * This is a plain data bag threaded explicitly into each generator — it exists
 * so the per-type generators can live in their own modules without re-querying
 * or re-deriving anything the prelude already established.
 */
export type RoundGenerationContext = {
  /** Tournament id (route param). */
  id: string;
  /** Session of the authenticated arbiter/admin, for the audit actor. */
  session: RoundGenerationSession;
  tournament: Tournament;
  /**
   * The pre-R1 sort check was acknowledged (`acknowledge: ["PARTICIPANTS_NOT_SORTED"]`,
   * legacy `?force=1`), or the unrated lottery runs.
   */
  force: boolean;
  /** `?engine=` — one-shot pairing engine for this generation (Swiss systems only, already applied to `stageSwissOverrides`). */
  engineOverride: PairingEngineType | null;
  /**
   * Set when `force` overrode a failed pre-R1 sort check (round 1 only). The
   * route records it in the audit log once the round was generated, so a
   * non-sorted start is never silent. Null otherwise.
   */
  startingOrderOverride: StartingOrderOverride | null;
  /**
   * `?manual=1` — a hand-made round for any of the seven types, created by
   * `generateManualRound` (manual.ts) instead of the per-type generator.
   */
  manual: boolean;
  /**
   * `?bracket=WINNER|LOSER` — the bracket side of a hand-made round in a
   * double-elimination knockout (ignored everywhere else); null when absent.
   */
  manualBracketSide: "WINNER" | "LOSER" | null;
  /**
   * `?unratedLottery=1` — the prelude already shuffled the starting list and
   * switched `unratedHandling` to SORT_TO_END (`tournament` reflects that).
   */
  unratedLottery: boolean;
  /**
   * The accepted blocks' writes (reopen, one more planned round, …): not yet
   * written — `tournament` / `activeStage` already show their effect. Every
   * round-creating transaction writes them with `writeAcceptedOverrides`
   * (overrides.ts), so they commit with the round or not at all. Empty or
   * absent when nothing was accepted.
   */
  acceptedOverrides?: readonly OverrideStep[];
  /**
   * The readiness check (`checkRoundGeneration`, dispatch.ts): plan only up
   * to the pairing engine — a Swiss system stops after its rating preflight,
   * the engine does not run (a read, for every arbiter who may view the
   * tournament). Never persisted.
   */
  checkOnly?: boolean;
  /** The players' fixed boards (individual systems); absent = nobody has one. */
  fixedBoards?: FixedBoards;

  activeStage: Stage;
  stageSystem: StagePairingSystem;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  isMultiStage: boolean;
  /** Stage the qualifiers of `activeStage` would enter, or null when terminal. */
  nextStageAfterActive: Stage | null;
  /** `tieAtCut: "PLAYOFF"` mini-stage — roster-scoped round-robin. */
  isPlayoffRoundRobin: boolean;
  isKnockout: boolean;
  /** A WAM whose groups play a knockout each (`isGroupKnockout`): `stageSystem` is KNOCKOUT then. */
  groupKnockout?: boolean;
  isPlacement: boolean;

  /** `rrMode` for the two round-robin systems, null for every other system. */
  rrMode: string | null;
  /** `StageGroup` rows of the active stage (`index` ASC); empty unless grouped RR. */
  stageGroups: StageGroup[];
  /**
   * `Tournament.rounds` patch a round-robin generator's transaction should apply.
   *
   * A round-robin schedule's real length is only known once the field is known,
   * so the single-stage generators have always rewritten `Tournament.rounds`
   * from it. In a multi-stage pipeline that is wrong: `Tournament.rounds` is the
   * WHOLE pipeline's planned length (`from-preset` writes the sum of the stages'
   * rounds) and overwriting it with one stage's length re-deadlocks the
   * `tournamentRoundsLimit` guard — the bracket could never open because the
   * tournament was "already at its last round". The stage's own length is
   * synced instead, via `markStageActive(tx, generationTarget(ctx), stage, totalRounds)`.
   */
  tournamentRoundsSync: (totalRounds: number) => { rounds?: number };

  nextRoundNumber: number;
  /**
   * Round 1 only: every player id of the tournament, read at the end of the
   * prelude — before any generator loads its engine input. `markStageActive`
   * re-reads them under the Tournament-row lock and refuses a changed set
   * (a player move committed meanwhile). `null` from round 2 on.
   */
  participantIds: readonly string[] | null;
  /**
   * The ids of the players withdrawn at the prelude's read (round 1: the
   * same statement as `participantIds`). `markStageActive` refuses when a
   * player was reinstated meanwhile (every round) or, for round 1, withdrawn
   * and seated by the round (409 entrantsChangedDuringGeneration).
   */
  withdrawnParticipantIds: readonly string[] | null;
  /**
   * Team types: the ids of the teams withdrawn at the prelude's read;
   * `markStageActive` refuses when one was reinstated meanwhile (409
   * entrantsChangedDuringGeneration, the team twin of FINDING-13). `null`
   * for the individual types.
   */
  withdrawnTeamIds: readonly string[] | null;
  /**
   * Round 2+: the id of the latest non-PENDING round the prelude read — the
   * round this generation follows on. `markStageActive` re-reads it under
   * the Tournament-row lock and refuses when it was deleted meanwhile (a
   * rounds DELETE takes the Tournament row after its round lock). `null` for
   * round 1.
   */
  predecessorRoundId: string | null;
  byeResult: ReturnType<typeof getByeResult>;

  t: RoundTranslators;
};

/** What `markStageActive` re-checks for this generation under the Tournament-row lock. */
export function generationTarget(ctx: RoundGenerationContext): GenerationTarget {
  return {
    id: ctx.id,
    type: ctx.tournament.type,
    participantIds: ctx.participantIds,
    withdrawnParticipantIds: ctx.withdrawnParticipantIds,
    withdrawnTeamIds: ctx.withdrawnTeamIds,
    predecessorRoundId: ctx.predecessorRoundId,
  };
}
