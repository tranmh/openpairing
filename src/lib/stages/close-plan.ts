import type { TransitionRule } from "@/lib/validations/stage";
import {
  computeQualifiers,
  effectiveTransitionRule,
  seedingFromQualifiers,
  toQualifierEntry,
  type EntrantKind,
  type PlayoffPlan,
  type QualifierEntry,
  type SeedAssignment,
  type TieAtCut,
} from "./transition";
import {
  applySeedOverrides,
  resolveConfirmedQualifiers,
  validateOverrideGroupQuotas,
} from "./qualifier-overrides";
import { stageErrorMessageKey, type StageErrorMessageKey } from "./stage-error-keys";
import { slotEntrantId } from "./slot-entrant";
import { isStageError, type StageError, type StageErrorCode, type StageRanking } from "./types";

/**
 * The pre-transaction decision of `POST /api/tournaments/[id]/stages/[stageId]/close`
 * (docs/plans/multi-stage-pipeline.md §Transition, §Cut-tie semantics).
 *
 * Given the stage's ranking (already checked against the arbiter's
 * `previewHash` by the route), its `transitionRule` and the arbiter's optional
 * overrides, decide what the close transaction materializes — or which 4xx
 * the route answers instead. Pure: no database, no translation. A refusal
 * carries a bare `stagesApi` key; the route translates it and keeps the
 * `{ code, error, details? }` body shape of the stage routes.
 *
 * What stays in the route: the guards and `loadTransitionTarget`, the ranking,
 * the basis round count and the preview-hash check (both precede this
 * decision), the transaction with its in-transaction re-check, the audit
 * entries and the response.
 */

/** Arbiter input of the close body (`stageCloseSchema`), as validated. */
export interface StageClosePlanInput {
  stageId: string;
  nextStageId: string;
  kind: EntrantKind;
  rule: TransitionRule;
  ranking: StageRanking;
  confirmedQualifierIds?: string[];
  manualSeedOverrides?: { entrantId: string; seed: number }[];
  /**
   * The closed stage's pairing system: a WAM of one group cuts a per-group
   * rule as its plain top K (`effectiveTransitionRule`). Absent: the stored
   * rule.
   */
  stageSystem?: string;
}

/** What the close transaction materializes. */
export interface StageClosePlanAccepted {
  ok: true;
  /** Qualifier rows — only the DEFINITE ones when a playoff is inserted. */
  qualified: QualifierEntry[];
  /** Next-stage seeding, after `manualSeedOverrides`. */
  seeding: SeedAssignment[];
  /** The preview's tie blocks; empty when the cut was decided by an arbiter-must-decide override. */
  tiesAtCut: TieAtCut[];
  /** Whether an arbiter's qualifier list replaced the computed cut. */
  resolvedByArbiter: boolean;
  /** Set when a Stichkampf mini-stage has to be inserted instead of transitioning. */
  playoffPlan: PlayoffPlan | null;
}

/**
 * The `stagesApi` keys the planner returns besides `stageErrorMessageKey`'s.
 * Source of `StageCloseMessageKey`; src/i18n/__tests__/lib-message-keys.test.ts
 * checks each exists in the message bundles.
 */
export const STAGE_CLOSE_MESSAGE_KEYS = [
  "invalidOverrides",
  "invalidOverrideGroupQuota",
  "notImplementedTransition",
] as const;
export type StageCloseMessageKey = (typeof STAGE_CLOSE_MESSAGE_KEYS)[number] | StageErrorMessageKey;

/** A 4xx the route answers as `{ code, error: t(messageKey, messageParams), details? }`. */
export interface StageCloseRefusal {
  ok: false;
  status: 400 | 409;
  /** `STAGE_` + the StageError code (`STAGE_INVALID_OVERRIDES` for a rejected override). */
  code: `STAGE_${StageErrorCode}`;
  /** Bare key in the `stagesApi` i18n namespace. */
  messageKey: StageCloseMessageKey;
  messageParams?: Record<string, string>;
  /**
   * Present (as a key) exactly when the response body carries `details` — even
   * when the value is undefined (a StageError without details), as before.
   */
  details?: unknown;
}

export type StageClosePlan = StageClosePlanAccepted | StageCloseRefusal;

/**
 * The StageError codes that mean "the pipeline cannot resolve this cut on
 * its own", all escaped the same way, by an explicit, re-validated qualifier
 * list:
 *
 *  - ARBITER_MUST_RESOLVE       — tieAtCut TIEBREAK could not separate them;
 *  - MULTIPLE_PLAYOFFS_REQUIRED — PLAYOFF, but several groups are tied at
 *    their own cuts and only one mini-stage per transition is modelled;
 *  - TEAM_PLAYOFF_UNSUPPORTED   — PLAYOFF over 3+ tied TEAMS (a two-team
 *    playoff is a KNOCKOUT_TEAM match and works);
 *  - PER_GROUP_CUT_REQUIRED     — a whole-field TOP_K over a grouped ranking
 *    (a WAM whose groups were drawn after the rule was authored, review
 *    finding 2): a list of the rule's K, or the rule edit while the next
 *    stage has no rounds (its wording names it).
 *
 * K_EXCEEDS_ROSTER is not among them (no list of K exists): its wording names
 * the rule edit.
 *
 * The qualifiers preview answers them with the material the transition
 * dialog's mandatory-override mode needs; the close accepts a list for them.
 */
export function isArbiterResolvableStageError(err: unknown): err is StageError {
  return (
    isStageError(err) &&
    (err.code === "ARBITER_MUST_RESOLVE" ||
      err.code === "MULTIPLE_PLAYOFFS_REQUIRED" ||
      err.code === "TEAM_PLAYOFF_UNSUPPORTED" ||
      err.code === "PER_GROUP_CUT_REQUIRED")
  );
}

/** The generic 400 for a qualifier list or seed order that does not fit the cut. */
function invalidOverrides(): StageCloseRefusal {
  return { ok: false, status: 400, code: "STAGE_INVALID_OVERRIDES", messageKey: "invalidOverrides" };
}

/**
 * Decide a stage close. Failures win in this order: the cut itself
 * (`computeQualifiers` StageErrors, including the arbiter-must-decide trio —
 * an INVALID list for those answers the trio's 409, not a 400), then the
 * confirmed-id list (count/membership, then the per-group quota), then
 * `manualSeedOverrides`.
 *
 * Throws what the route maps itself: a non-StageError out of
 * `computeQualifiers`, and any error raised while building the roster from an
 * arbiter-must-decide override (that step runs outside the cut's catch, so a
 * StageError there reaches the route's generic StageError handler).
 */
export function planStageClose(input: StageClosePlanInput): StageClosePlan {
  const { stageId, nextStageId, kind, ranking } = input;
  const rule = effectiveTransitionRule(input.rule, ranking, input.stageSystem);

  const rankedEntrantIds = ranking.map(
    (entry) => slotEntrantId(entry, kind) ?? "",
  );

  /**
   * The ONE gate every arbiter-confirmed list passes before it becomes a
   * roster: M6 — a `TOP_K_PER_GROUP` override must respect the cut's SHAPE, not
   * just its size. `resolveConfirmedQualifiers` counts; without this, "top 2 of
   * each of four groups" is satisfied by eight entrants all taken from group A.
   * Returns the 400 to send, or the qualifier rows and their seeding when the
   * list is well-shaped (which includes every non-per-group rule — nothing
   * changes for those).
   */
  const adoptConfirmed = (
    confirmed: string[],
    expectedByGroup?: ReadonlyMap<number, number>,
  ): StageCloseRefusal | { qualified: QualifierEntry[]; seeding: SeedAssignment[] } => {
    const quotaFailure = groupQuotaFailure(rule, ranking, rankedEntrantIds, confirmed, expectedByGroup);
    if (quotaFailure) return quotaFailure;
    const qualified = pickQualified(ranking, rankedEntrantIds, confirmed, kind);
    return { qualified, seeding: seedingFromQualifiers(qualified, kind, rule) };
  };

  let qualified: QualifierEntry[];
  let seeding: SeedAssignment[];
  let tiesAtCut: TieAtCut[] = [];
  let resolvedByArbiter = false;
  let playoffPlan: PlayoffPlan | null = null;

  try {
    const preview = computeQualifiers({ stageId, nextStageId, kind, rule, ranking });
    qualified = preview.qualified;
    seeding = preview.nextStageSeeding;
    tiesAtCut = preview.tiesAtCut;

    if (preview.playoff) {
      // `tieAtCut: "PLAYOFF"` and the boundary really is undecidable. Two ways
      // out, and the arbiter picks by whether they send a qualifier list:
      //
      //  - no list → insert the Stichkampf (the configured behavior). `qualified`
      //    is already only the DEFINITE part, which is what gets materialized on
      //    the real next stage now.
      //  - a full list (`expectedQualifierCount` ids, not the definite count) →
      //    the arbiter decided by hand and the playoff is skipped entirely. This
      //    matters: a PLAYOFF pipeline must not become unclosable when there is
      //    no time to play a tiebreak.
      const confirmed = input.confirmedQualifierIds
        ? resolveConfirmedQualifiers(
            input.confirmedQualifierIds,
            rankedEntrantIds,
            preview.playoff.expectedQualifierCount,
          )
        : null;
      if (input.confirmedQualifierIds && !confirmed) return invalidOverrides();
      if (confirmed) {
        const adopted = adoptConfirmed(confirmed);
        if ("ok" in adopted) return adopted;
        ({ qualified, seeding } = adopted);
        resolvedByArbiter = true;
      } else {
        playoffPlan = preview.playoff;
      }
    } else if (input.confirmedQualifierIds) {
      // A confirmation list sent for an already-decided cut must agree with it —
      // silently preferring one over the other would make the audit trail lie.
      const confirmed = resolveConfirmedQualifiers(
        input.confirmedQualifierIds,
        rankedEntrantIds,
        preview.k,
      );
      if (!confirmed) return invalidOverrides();
      // The list has the computed cut's shape per group too: under
      // ALL_ADVANCE a tied group sends more than k, and sending the computed
      // cut back must not fail the quota.
      const adopted = adoptConfirmed(confirmed, qualifiersPerGroup(preview.qualified));
      if ("ok" in adopted) return adopted;
      ({ qualified, seeding } = adopted);
      resolvedByArbiter =
        confirmed.join("|") !== preview.qualified.map((q) => q.entrantId).join("|");
    }
  } catch (err) {
    if (isArbiterResolvableStageError(err)) {
      // How many ids that list must carry is NOT `rule.k` for a per-group cut
      // (`TOP_K_PER_GROUP` advances k out of EVERY group), so the count comes
      // from the error itself — `computeQualifiers` knows the group count and
      // reports the total it was going to produce.
      const k =
        (err.details?.expectedQualifierCount as number | undefined) ??
        (rule.k as number) ??
        0;
      const confirmed = input.confirmedQualifierIds
        ? resolveConfirmedQualifiers(input.confirmedQualifierIds, rankedEntrantIds, k)
        : null;
      if (!confirmed) {
        return {
          ok: false,
          status: 409,
          code: `STAGE_${err.code}`,
          messageKey: stageErrorMessageKey(err.code),
          details: err.details,
        };
      }
      // Outside the try on purpose (as it always was): a StageError raised
      // while seeding an arbiter-must-decide override is not re-read as a cut
      // failure.
      const adopted = adoptConfirmed(confirmed);
      if ("ok" in adopted) return adopted;
      ({ qualified, seeding } = adopted);
      resolvedByArbiter = true;
    } else if (isStageError(err) && err.code === "NOT_IMPLEMENTED") {
      return {
        ok: false,
        status: 409,
        code: "STAGE_NOT_IMPLEMENTED",
        messageKey: "notImplementedTransition",
        details: err.details,
      };
    } else if (isStageError(err)) {
      return {
        ok: false,
        status: 409,
        code: `STAGE_${err.code}`,
        messageKey: stageErrorMessageKey(err.code),
      };
    } else {
      throw err;
    }
  }

  if (input.manualSeedOverrides) {
    // Over the DEFINITE qualifiers when a playoff is being inserted — the
    // playoff's winners are seeded after them, by the playoff's own close.
    const reseeded = applySeedOverrides(seeding, input.manualSeedOverrides);
    if (!reseeded) return invalidOverrides();
    seeding = reseeded;
  }

  return { ok: true, qualified, seeding, tiesAtCut, resolvedByArbiter, playoffPlan };
}

/**
 * The per-group quota 400 for an arbiter-confirmed list, or null when the list
 * is well-shaped. Only a `TOP_K_PER_GROUP` rule with a numeric `k` has a shape
 * to check; every other rule passes untouched.
 */
function groupQuotaFailure(
  rule: TransitionRule,
  ranking: StageRanking,
  rankedEntrantIds: string[],
  confirmedIds: string[],
  expectedByGroup?: ReadonlyMap<number, number>,
): StageCloseRefusal | null {
  if (rule.kind !== "TOP_K_PER_GROUP" || typeof rule.k !== "number") return null;
  const invalidOverrides = validateOverrideGroupQuotas({
    confirmedIds,
    ranking: ranking.map((entry, i) => ({
      entrantId: rankedEntrantIds[i],
      groupIndex: entry.groupIndex,
      groupLabel: entry.groupLabel,
      outsideGroups: entry.outsideGroups,
    })),
    kPerGroup: rule.k,
    ...(expectedByGroup ? { expectedByGroup } : {}),
  });
  if (invalidOverrides.length === 0) return null;
  return {
    ok: false,
    status: 400,
    code: "STAGE_INVALID_OVERRIDES",
    messageKey: "invalidOverrideGroupQuota",
    messageParams: {
      groups: invalidOverrides
        .map((quota) => quota.groupLabel ?? String((quota.groupIndex ?? 0) + 1))
        .join(", "),
    },
    // Named per group, so the dialog can point at the offending column
    // instead of repeating a generic sentence.
    details: { invalidOverrides },
  };
}

/** How many of a computed cut's qualifiers each group sends, keyed by `groupIndex` (0 when ungrouped). */
function qualifiersPerGroup(qualified: QualifierEntry[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const entry of qualified) {
    const groupIndex = entry.groupIndex ?? 0;
    counts.set(groupIndex, (counts.get(groupIndex) ?? 0) + 1);
  }
  return counts;
}

/**
 * Qualifier rows for an arbiter-confirmed id list, in ranking order (so
 * `entryRank` and the default seed order stay the stage's own ranking).
 *
 * Built through `toQualifierEntry` so the group provenance travels with the
 * entry: without it a manual override of a grouped cut would lose the group and
 * `CROSS_GROUP_SNAKE` seeding would fail with GROUPS_REQUIRED.
 */
function pickQualified(
  ranking: StageRanking,
  rankedEntrantIds: string[],
  confirmedIds: string[],
  kind: EntrantKind,
): QualifierEntry[] {
  const wanted = new Set(confirmedIds);
  const out: QualifierEntry[] = [];
  ranking.forEach((entry, i) => {
    const entrantId = rankedEntrantIds[i];
    if (!wanted.has(entrantId)) return;
    out.push(toQualifierEntry(entry, kind, entrantId));
  });
  return out;
}
