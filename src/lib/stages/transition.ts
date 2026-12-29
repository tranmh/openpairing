import { createHash } from "crypto";
import type {
  Stage,
  StageStatus,
  TiebreakType,
} from "@/generated/prisma/client";
import type { TransitionRule } from "@/lib/validations/stage";
import { getStageEngine } from "./registry";
import { orderQualifiersForSeeding } from "./seeding";
import { markStageCompleted } from "./stage-status";
import { slotEntrantId, slotEntrantRef } from "./slot-entrant";
import {
  StageError,
  type StageContext,
  type StageErrorCode,
  type StageExecutor,
  type StageRanking,
  type StageRankingEntry,
} from "./types";
import { isSystem } from "@/lib/tournament-types";

/**
 * Stage transition — "who advances from this stage, and how does the next one
 * start" (docs/plans/multi-stage-pipeline.md §Transition, §Cut-tie semantics).
 *
 * Split in two halves on purpose:
 *
 *  - {@link computeQualifiers} is **pure** (no DB, no writes). Given a stage
 *    ranking and the stage's `transitionRule` it produces the whole preview the
 *    `GET /stages/[stageId]/qualifiers` endpoint returns, including a
 *    `previewHash` so `POST .../close` can detect that the standings moved
 *    between preview and confirmation.
 *  - {@link executeTransition} performs the only writes: the next stage's
 *    `StageSlot` roster (seed + provenance `entryRank`) and the closing stage's
 *    flip to COMPLETED. It is idempotent, so a retried close is a no-op.
 *
 * **Implemented rule variants** (Phase 4 + Phase 5 + Phase 6): `kind: "TOP_K"`
 * and `kind: "TOP_K_PER_GROUP"`; `seeding: "PRESERVE_RANK" |
 * "CROSS_GROUP_SNAKE" | "SEEDING_MAP" | "MANUAL"` (see
 * src/lib/stages/seeding.ts); all three `tieAtCut` policies. Still open:
 * `kind: "ALL"`. Reaching it raises `NOT_IMPLEMENTED` — never a silent fallback
 * onto the TOP_K path, which would quietly produce a different field than the
 * arbiter configured.
 *
 * **The three cut-tie policies** all key on the same definition of "tied" (the
 * ranking gave them the SAME rank, see {@link sameRank}) and differ only in what
 * happens then:
 *
 *  - `TIEBREAK` — ARBITER_MUST_RESOLVE. The ranking already applied the tiebreak
 *    chain; if that did not separate them, a human must pick.
 *  - `PLAYOFF` — the preview carries a {@link PlayoffPlan} instead of throwing.
 *    `close` inserts a Stichkampf mini-stage (src/lib/stages/playoff.ts) between
 *    the closing stage and the real next one; the definite qualifiers are
 *    materialized on the real next stage immediately, the playoff's own close
 *    appends its winners (see `append` on {@link executeTransition}).
 *  - `ALL_ADVANCE` — the whole shared-rank block advances, so the qualifier count
 *    may exceed `k`. The KO/placement generators pad to the next power of two and
 *    hand the byes to the top seeds, so no roster is ever truncated.
 *
 * **Status semantics decision (important)**: closing a stage does NOT set the
 * next stage ACTIVE. It stays PENDING and becomes ACTIVE the moment its first
 * round is generated, because that is exactly what Phase 2 already does
 * (`resolveActiveStage` resolves the lowest-index PENDING stage when nothing is
 * ACTIVE, and the rounds route calls `markStageActive` inside the round's
 * transaction). Activating at close time would mean a pipeline sits in ACTIVE
 * with zero rounds, and a `reopen` would have to unwind a status the round
 * transaction owns.
 */

// ─── Preview shapes ────────────────────────────────────────────────────────

export type EntrantKind = "individual" | "team";

/** One entrant on either side of the cut. */
export interface QualifierEntry {
  /** playerId for individual stages, teamId for team stages. */
  entrantId: string;
  playerId?: string;
  teamId?: string;
  /** Rank in the stage being closed. */
  rank: number;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  /**
   * Set only for withdrawn (inactive) entrants. They are never qualifiers — the
   * dialog shows them on the eliminated side with this marker so it is obvious
   * *why* a player above the cut line did not advance.
   */
  withdrawn?: true;
  /** Group provenance for a grouped (round-robin) predecessor stage. */
  group?: string | null;
  groupIndex?: number | null;
  groupLabel?: string | null;
}

/**
 * A block of entrants that share a score and straddle the cut line.
 *
 * `decidedBy` names the tiebreak that separated the last qualifier from the
 * first eliminated entrant — the value the transition dialog shows next to the
 * amber cut line. It is null only under `tieAtCut: "ALL_ADVANCE"`, where no
 * tiebreak decided anything because the whole block advanced; under `TIEBREAK` a
 * block no tiebreak could separate raises ARBITER_MUST_RESOLVE, and under
 * `PLAYOFF` it becomes a {@link PlayoffPlan}.
 */
export interface TieAtCut {
  score: number;
  /** Whole tied block, in ranking order. Withdrawn entrants are excluded. */
  entrantIds: string[];
  qualifiedEntrantIds: string[];
  eliminatedEntrantIds: string[];
  decidedBy: TiebreakType | null;
  /**
   * Which group's cut this block straddles (`TOP_K_PER_GROUP`). Absent for a
   * whole-stage cut — a per-group cut produces one block per affected group, and
   * the dialog has to say which group each amber line belongs to.
   */
  groupIndex?: number;
  groupLabel?: string | null;
}

/** One `StageSlot` to create on the next stage. */
export interface SeedAssignment {
  seed: number;
  /** Provenance: the entrant's rank in the stage being closed. */
  entryRank: number;
  playerId?: string;
  teamId?: string;
}

/**
 * What a `tieAtCut: "PLAYOFF"` cut needs before the next stage can start
 * (docs/plans/multi-stage-pipeline.md §Cut-tie semantics).
 *
 * Purely descriptive — `computeQualifiers` never writes. `POST .../close` turns
 * this into a real `Stage` row via `insertPlayoffStage`
 * (src/lib/stages/playoff.ts).
 *
 * **Time control is deliberately NOT modelled.** A Stichkampf is normally played
 * at a faster rate (Blitz, sometimes Armageddon), but time control is not part of
 * the stage data model at all — it is a tournament-level/arbiter concern, and the
 * KO tiebreak-chain machinery (`src/lib/knockout/tiebreak-round.ts`) covers the
 * fast-playoff case *inside* a knockout match. A 2-entrant playoff is therefore a
 * KNOCKOUT stage, so a drawn Stichkampf automatically inherits the tournament's
 * configured rapid/blitz/armageddon chain.
 */
export interface PlayoffPlan {
  /**
   * The entrants the ranking could not separate, in ranking order. They all
   * share {@link PlayoffPlan.cutRank}.
   */
  tiedEntrantIds: string[];
  /** How many of the cut's seats these entrants are competing for (>= 1). */
  disputedSeats: number;
  /** Qualifiers already decided (ranked above the tied block), ranking order. */
  definiteQualifierIds: string[];
  /**
   * Total qualifiers the next stage receives once the playoff is decided
   * (`definiteQualifierIds.length + disputedSeats`, i.e. `k` — or `k * groups`
   * for a per-group cut). The close route validates a manual override that
   * BYPASSES the playoff against this number.
   */
  expectedQualifierCount: number;
  /**
   * `KNOCKOUT` for exactly two tied entrants (one match, and a draw falls into
   * the tournament's KO tiebreak chain), `ROUND_ROBIN` — a single cycle — for
   * three or more, because a bracket would hand somebody a free bye.
   *
   * Team stages get `KNOCKOUT_TEAM`; a team playoff with three or more tied teams
   * would need a roster-scoped RR_TEAM generator, which is not wired, so it is
   * refused at preview time (`TEAM_PLAYOFF_UNSUPPORTED`) instead of failing later
   * when the arbiter tries to generate its first round.
   */
  pairingSystem: "KNOCKOUT" | "ROUND_ROBIN" | "KNOCKOUT_TEAM";
  /** The rank every tied entrant shares; becomes their `StageSlot.entryRank`. */
  cutRank: number;
  score: number;
  /** Which group's cut is disputed (`TOP_K_PER_GROUP`). */
  groupIndex?: number;
  groupLabel?: string | null;
}

export interface QualifierPreview {
  stageId: string;
  nextStageId: string;
  kind: EntrantKind;
  /**
   * TOTAL number of qualifiers this preview materializes, i.e. the next stage's
   * entry size. For `TOP_K_PER_GROUP` that is `rule.k * groupCount`, not
   * `rule.k` — every caller that validates an arbiter's confirmation list against
   * "how many advance" needs the total.
   *
   * It is NOT always `rule.k`: under `ALL_ADVANCE` a shared-rank block at the cut
   * widens it, and under `PLAYOFF` it counts only the DEFINITE qualifiers (the
   * disputed seats are filled later by the playoff — see
   * {@link QualifierPreview.playoff}).
   */
  k: number;
  /** `rule.k` for `TOP_K_PER_GROUP` (how many advance out of EACH group). */
  kPerGroup?: number;
  policy: TransitionRule["tieAtCut"];
  seeding: TransitionRule["seeding"];
  qualified: QualifierEntry[];
  eliminated: QualifierEntry[];
  tiesAtCut: TieAtCut[];
  /**
   * Withdrawn entrants that were ranked ABOVE the effective cut line, i.e. the
   * ones whose withdrawal actually promoted somebody. Empty when nobody in
   * contention withdrew.
   */
  withdrawnSkipped: string[];
  nextStageSeeding: SeedAssignment[];
  /**
   * Set only under `tieAtCut: "PLAYOFF"` when the cut boundary is genuinely
   * undecidable. Absent means "no Stichkampf needed" — including for a PLAYOFF
   * rule whose cut happened to land on a clean boundary.
   */
  playoff?: PlayoffPlan;
  /** Stable digest over ranking + rule; `close` rejects a stale one. */
  previewHash: string;
}

export interface ComputeQualifiersInput {
  stageId: string;
  nextStageId: string;
  kind: EntrantKind;
  rule: TransitionRule;
  /** Ranking of the stage being closed, best first (see `StageEngine.rankStage`). */
  ranking: StageRanking;
}

/**
 * The rule a stage's close cuts by. A WAM stage's groups are drawn after its
 * pipeline is authored (`Player.group`), so a per-group rule may meet a WAM
 * of ONE group (review finding 2(b) of the WAM knockout on stages): that
 * group is the whole table (its ranking carries no `groupIndex`), so the
 * rule is its plain top K, and a cross-group seeding keeps the rank order.
 * Every other stage, and a WAM of two or more groups, cuts by the stored
 * rule. The qualifiers preview and the close both cut by this rule, so the
 * preview hash they compare agrees.
 */
export function effectiveTransitionRule(
  rule: TransitionRule,
  ranking: StageRanking,
  stageSystem: string | undefined,
): TransitionRule {
  if (stageSystem === undefined || !isSystem(stageSystem, "WAM") || rule.kind !== "TOP_K_PER_GROUP") return rule;
  const grouped = ranking.some(
    (entry) => entry.outsideGroups !== true && entry.groupIndex !== null && entry.groupIndex !== undefined,
  );
  if (grouped) return rule;
  return {
    ...rule,
    kind: "TOP_K",
    ...(rule.seeding === "CROSS_GROUP_SNAKE" ? { seeding: "PRESERVE_RANK" as const } : {}),
  };
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function entrantIdOf(entry: StageRankingEntry, kind: EntrantKind): string | null {
  return slotEntrantId(entry, kind);
}

export function toQualifierEntry(
  entry: StageRankingEntry,
  kind: EntrantKind,
  entrantId: string,
): QualifierEntry {
  return {
    entrantId,
    ...(kind === "team" ? { teamId: entrantId } : { playerId: entrantId }),
    rank: entry.rank,
    score: entry.score,
    tiebreaks: entry.tiebreaks,
    ...(entry.withdrawn ? { withdrawn: true as const } : {}),
    // Group provenance is what makes CROSS_GROUP_SNAKE / grouped PRESERVE_RANK
    // possible downstream, and what the transition dialog prints next to a
    // per-group cut line.
    ...(entry.group !== undefined ? { group: entry.group } : {}),
    ...(entry.groupIndex !== undefined ? { groupIndex: entry.groupIndex } : {}),
    ...(entry.groupLabel !== undefined ? { groupLabel: entry.groupLabel } : {}),
  };
}

/**
 * Two entrants are tied iff the ranking gave them the SAME rank.
 *
 * Not "equal score and equal tiebreak values": that definition is wrong for a
 * knockout stage feeding another stage. `createKnockoutStageEngine.rankStage`
 * reports `score: 0` and an empty tiebreak list for every entrant — elimination
 * depth lives entirely in `rank` — so score+tiebreak equality declared the whole
 * bracket tied and raised ARBITER_MUST_RESOLVE on every KO cut, including cuts
 * that fall on a clean rank boundary.
 *
 * Score-based rankings are unaffected: `calculateStandings` /
 * `calculateTeamStandings` assign a shared rank exactly when score and every
 * computed tiebreak value match (`tiedOnCurrentValues` in
 * src/lib/tiebreak/calculator.ts), so equal rank ⇔ equal score + tiebreaks
 * there. With rank as the criterion, a KO ranking only ties inside a genuinely
 * shared elimination rank (e.g. the four quarter-final losers), which is exactly
 * when an arbiter really does have to pick.
 */
function sameRank(a: StageRankingEntry, b: StageRankingEntry): boolean {
  return a.rank === b.rank;
}

/** First tiebreak whose value differs between two entries, or null. */
function decidingTiebreak(
  a: StageRankingEntry,
  b: StageRankingEntry,
): TiebreakType | null {
  const shared = Math.min(a.tiebreaks.length, b.tiebreaks.length);
  for (let i = 0; i < shared; i++) {
    if (a.tiebreaks[i].value !== b.tiebreaks[i].value) return a.tiebreaks[i].type;
  }
  return null;
}

/**
 * Stable digest over everything the cut depends on: the rule and the ranking
 * (entrant order, ranks, scores and every tiebreak value). Re-entering a result
 * or re-running a tiebreak therefore changes the hash and a submitted `close`
 * with the old one is rejected as STALE_PREVIEW.
 *
 * Deliberately NOT part of the hash: the derived qualifier/seed lists (a pure
 * function of the inputs) and anything volatile (timestamps, tiebreak column
 * labels, player names) which would invalidate a preview that is still correct.
 */
export function computePreviewHash(args: {
  stageId: string;
  nextStageId: string;
  rule: TransitionRule;
  ranking: StageRanking;
}): string {
  const payload = JSON.stringify({
    v: 3,
    stageId: args.stageId,
    nextStageId: args.nextStageId,
    // The ACTIVE entrant set is part of the cut: a withdrawal between preview and
    // confirmation moves the cut line (the next active entrant is promoted)
    // without changing a single score, rank or tiebreak value. Without this the
    // hash would still match and `close` would materialize a roster the arbiter
    // never saw.
    active: args.ranking
      .filter((entry) => entry.withdrawn !== true)
      .map((entry) => slotEntrantId(entry) ?? ""),
    // Group membership is part of a per-group cut AND of the cross-group seed
    // order: re-splitting the groups changes the qualifier set and the bracket
    // without moving a single score, rank or tiebreak value.
    groups: args.ranking.map((entry) => entry.groupIndex ?? entry.group ?? null),
    rule: {
      kind: args.rule.kind,
      k: args.rule.k ?? null,
      seeding: args.rule.seeding,
      seedingMap: args.rule.seedingMap ?? null,
      tieAtCut: args.rule.tieAtCut,
    },
    ranking: args.ranking.map((entry) => [
      slotEntrantId(entry) ?? "",
      entry.rank,
      entry.score,
      entry.tiebreaks.map((tb) => [tb.type, tb.value]),
    ]),
  });
  return createHash("sha256").update(payload).digest("hex");
}

// ─── computeQualifiers ─────────────────────────────────────────────────────

/** One ranked entrant, paired with its resolved id. */
interface RankedItem {
  entry: StageRankingEntry;
  entrantId: string;
}

/** Everything the shared cut routine needs to build a good error message. */
interface CutContext {
  stageId: string;
  previewHash: string;
  /** Total qualifiers the rule asks for — echoed into ARBITER_MUST_RESOLVE. */
  expectedQualifierCount: number;
  /** Which of the three cut-tie policies applies to this block. */
  policy: TransitionRule["tieAtCut"];
  /** Individual vs team — decides which pairing system a playoff can use. */
  kind: EntrantKind;
  groupIndex?: number;
  groupLabel?: string | null;
}

interface CutResult {
  /** Positions inside `items` that advance, best first. */
  qualified: number[];
  /** Ids of withdrawals that actually promoted somebody. */
  withdrawnSkipped: string[];
  /** Set when a TIEBREAK decided an equal-score cut, or ALL_ADVANCE widened it. */
  tie?: TieAtCut;
  /** Set under PLAYOFF when the boundary is undecidable. */
  playoff?: PlayoffPlan;
}

/**
 * Which pairing system a Stichkampf between `tiedCount` entrants uses.
 *
 * Two entrants → one match, so a KNOCKOUT stage: a drawn Stichkampf then falls
 * into the tournament's configured KO tiebreak chain (rapid → blitz → armageddon)
 * for free, which is exactly the traditional handling. Three or more → a
 * single-cycle round-robin, because a bracket of three would hand one of them a
 * free bye and decide the seat on the draw rather than on the board.
 *
 * @throws StageError TEAM_PLAYOFF_UNSUPPORTED for three or more tied TEAMS: that
 *   needs a roster-scoped RR_TEAM generator, which is not wired. Refusing here (at
 *   preview time, with the tied teams named) beats accepting the close and dying
 *   when the arbiter generates the playoff's first round.
 */
/** Build a `StageError` scoped to a cut, so every branch below constructs it identically. */
function cutStageError(
  code: StageErrorCode,
  message: string,
  ctx: { stageId: string },
  details: Record<string, unknown>,
): StageError {
  return new StageError(code, message, { stageId: ctx.stageId, details });
}

function playoffSystem(
  tiedCount: number,
  ctx: CutContext,
): PlayoffPlan["pairingSystem"] {
  if (ctx.kind === "team") {
    if (tiedCount === 2) return "KNOCKOUT_TEAM";
    throw cutStageError(
      "TEAM_PLAYOFF_UNSUPPORTED",
      `Stage ${ctx.stageId} has ${tiedCount} tied TEAMS at its cut — a team playoff is only supported as a two-team knockout match, so this cut must be resolved manually`,
      ctx,
      {
        tiedCount,
        previewHash: ctx.previewHash,
        expectedQualifierCount: ctx.expectedQualifierCount,
      },
    );
  }
  return tiedCount === 2 ? "KNOCKOUT" : "ROUND_ROBIN";
}

/** `groupIndex`/`groupLabel` to splice onto a tie/playoff report — empty for a whole-stage cut. */
type GroupProvenance = { groupIndex?: number; groupLabel?: string | null };

function groupProvenanceOf(ctx: CutContext): GroupProvenance {
  return ctx.groupIndex === undefined
    ? {}
    : { groupIndex: ctx.groupIndex, groupLabel: ctx.groupLabel ?? null };
}

/** `items[cutPosition]`'s block-mates (same rank), as positions and as ids. */
function tiedBlockAt(
  items: RankedItem[],
  activePositions: number[],
  lastQualifier: StageRankingEntry,
): { tiedPositions: number[]; tied: string[] } {
  const tiedPositions = activePositions.filter((i) =>
    sameRank(items[i].entry, lastQualifier),
  );
  return { tiedPositions, tied: tiedPositions.map((i) => items[i].entrantId) };
}

/**
 * `tieAtCut: "ALL_ADVANCE"` — the whole shared-rank block advances: the next
 * stage's roster grows past `k` and its bracket pads to the next power of two
 * (byes to the top seeds). No truncation, ever.
 */
function resolveAllAdvanceTie(
  qualified: number[],
  tiedPositions: number[],
  tied: string[],
  lastQualifier: StageRankingEntry,
  withdrawnSkipped: string[],
  groupProvenance: GroupProvenance,
): CutResult {
  const expanded = [...new Set([...qualified, ...tiedPositions])].sort(
    (a, b) => a - b,
  );
  return {
    qualified: expanded,
    withdrawnSkipped,
    tie: {
      score: lastQualifier.score,
      entrantIds: tied,
      qualifiedEntrantIds: tied,
      eliminatedEntrantIds: [],
      // Nothing decided this block — the policy widened it.
      decidedBy: null,
      ...groupProvenance,
    },
  };
}

/**
 * `tieAtCut: "PLAYOFF"` — the qualifiers ABOVE the tied block are already
 * decided; the block plays a Stichkampf for whatever is left of the cut.
 * `qualified` therefore shrinks to the definite ones and the caller inserts
 * the mini-stage.
 */
function resolvePlayoffTie(
  items: RankedItem[],
  qualified: number[],
  tiedPositions: number[],
  tied: string[],
  lastQualifier: StageRankingEntry,
  withdrawnSkipped: string[],
  groupProvenance: GroupProvenance,
  ctx: CutContext,
): CutResult {
  const tiedSet = new Set(tiedPositions);
  const definitePositions = qualified.filter((i) => !tiedSet.has(i));
  const disputedSeats = qualified.length - definitePositions.length;
  return {
    qualified: definitePositions,
    withdrawnSkipped,
    playoff: {
      tiedEntrantIds: tied,
      disputedSeats,
      definiteQualifierIds: definitePositions.map((i) => items[i].entrantId),
      expectedQualifierCount: ctx.expectedQualifierCount,
      pairingSystem: playoffSystem(tied.length, ctx),
      cutRank: lastQualifier.rank,
      score: lastQualifier.score,
      ...groupProvenance,
    },
  };
}

/**
 * `tieAtCut: "TIEBREAK"` (the default/arbiter-required policy) — the ranking
 * itself could not separate the block, so a human must pick. Never a silent
 * coin flip.
 */
function resolveArbiterRequiredTie(
  lastQualifier: StageRankingEntry,
  tied: string[],
  ctx: CutContext,
): never {
  throw cutStageError(
    "ARBITER_MUST_RESOLVE",
    `Entrants at the cut of stage ${ctx.stageId}${
      ctx.groupIndex === undefined ? "" : ` (group ${ctx.groupIndex})`
    } share rank ${lastQualifier.rank} — the ranking cannot separate them, so an arbiter must decide who advances`,
    ctx,
    {
      tiedEntrantIds: tied,
      cutRank: lastQualifier.rank,
      score: lastQualifier.score,
      previewHash: ctx.previewHash,
      // The close route needs to know how many ids a manual override must
      // carry; for a per-group cut that is NOT `rule.k`.
      expectedQualifierCount: ctx.expectedQualifierCount,
      ...groupProvenanceOf(ctx),
    },
  );
}

/**
 * The cut boundary straddles a block the ranking gave the SAME rank (equal
 * score and every configured tiebreak, or the same knockout elimination
 * depth). What happens now is exactly the `tieAtCut` policy — dispatched to
 * one of the three resolvers above.
 */
function resolveRankTie(
  items: RankedItem[],
  activePositions: number[],
  qualified: number[],
  lastQualifier: StageRankingEntry,
  withdrawnSkipped: string[],
  ctx: CutContext,
): CutResult {
  const { tiedPositions, tied } = tiedBlockAt(items, activePositions, lastQualifier);
  const groupProvenance = groupProvenanceOf(ctx);

  if (ctx.policy === "ALL_ADVANCE") {
    return resolveAllAdvanceTie(
      qualified,
      tiedPositions,
      tied,
      lastQualifier,
      withdrawnSkipped,
      groupProvenance,
    );
  }

  if (ctx.policy === "PLAYOFF") {
    return resolvePlayoffTie(
      items,
      qualified,
      tiedPositions,
      tied,
      lastQualifier,
      withdrawnSkipped,
      groupProvenance,
      ctx,
    );
  }

  return resolveArbiterRequiredTie(lastQualifier, tied, ctx);
}

/**
 * The cut boundary falls between distinct ranks, but the last-qualifier /
 * first-eliminated pair happen to share a raw score. An equal-score cut is
 * only worth flagging when a TIEBREAK is what decided it — that is the value
 * the transition dialog prints next to the amber cut line. Equal scores with
 * no deciding tiebreak but distinct ranks means the ranking separated them by
 * something that is not a tiebreak column (a KO stage's elimination depth),
 * so there is nothing ambiguous to show. This is independent of `tieAtCut`:
 * the boundary itself was already decided, so every policy reports it the
 * same way.
 */
function resolveScoreTie(
  items: RankedItem[],
  activePositions: number[],
  qualified: number[],
  lastQualifier: StageRankingEntry,
  firstEliminated: StageRankingEntry,
  withdrawnSkipped: string[],
  ctx: CutContext,
): CutResult {
  const decidedBy = decidingTiebreak(lastQualifier, firstEliminated);
  if (lastQualifier.score !== firstEliminated.score || decidedBy === null) {
    return { qualified, withdrawnSkipped };
  }

  const score = lastQualifier.score;
  const blockPositions = activePositions.filter((i) => items[i].entry.score === score);
  const qualifiedSet = new Set(qualified);
  return {
    qualified,
    withdrawnSkipped,
    tie: {
      score,
      entrantIds: blockPositions.map((i) => items[i].entrantId),
      qualifiedEntrantIds: blockPositions
        .filter((i) => qualifiedSet.has(i))
        .map((i) => items[i].entrantId),
      eliminatedEntrantIds: blockPositions
        .filter((i) => !qualifiedSet.has(i))
        .map((i) => items[i].entrantId),
      decidedBy,
      ...groupProvenanceOf(ctx),
    },
  };
}

/** Ids of withdrawn entrants ranked ABOVE the cut — the ones whose withdrawal actually promoted somebody. */
function computeWithdrawnSkipped(items: RankedItem[], cutPosition: number): string[] {
  return items
    .map((item, i) =>
      item.entry.withdrawn === true && i < cutPosition ? item.entrantId : null,
    )
    .filter((id): id is string => id !== null);
}

/**
 * Cut one ordered block of entrants at `k` — the single implementation behind
 * both `TOP_K` (block = the whole stage) and `TOP_K_PER_GROUP` (one block per
 * group). Keeping it shared is what makes the withdrawn-skip and cut-tie
 * semantics provably identical in both modes.
 *
 * Slim dispatcher: validate the roster size, locate the boundary (if any),
 * and hand the tie analysis to {@link resolveRankTie} or
 * {@link resolveScoreTie} depending on whether the boundary pair shares a
 * rank or merely a raw score.
 */
function cutBlock(items: RankedItem[], k: number, ctx: CutContext): CutResult {
  const activePositions = items
    .map((item, i) => (item.entry.withdrawn === true ? -1 : i))
    .filter((i) => i >= 0);

  if (items.length === 0 || k > activePositions.length) {
    throw cutStageError(
      "K_EXCEEDS_ROSTER",
      `Transition wants ${k} qualifiers${
        ctx.groupIndex === undefined ? "" : ` from group ${ctx.groupIndex}`
      } out of ${activePositions.length} active ranked entrants (of ${items.length} ranked) — k must not exceed the active roster`,
      ctx,
      {
        k,
        rosterSize: activePositions.length,
        rankedSize: items.length,
        ...(ctx.groupIndex === undefined ? {} : { groupIndex: ctx.groupIndex }),
      },
    );
  }

  const qualified = activePositions.slice(0, k);
  const cutPosition = qualified[k - 1];
  /** First ACTIVE entrant below the cut, or undefined when everyone advances. */
  const firstEliminatedPosition = activePositions[k];

  const withdrawnSkipped = computeWithdrawnSkipped(items, cutPosition);

  if (firstEliminatedPosition === undefined) {
    // k === activeCount: there is no boundary to straddle, so no tie analysis.
    return { qualified, withdrawnSkipped };
  }

  const lastQualifier = items[cutPosition].entry;
  const firstEliminated = items[firstEliminatedPosition].entry;

  if (sameRank(lastQualifier, firstEliminated)) {
    return resolveRankTie(items, activePositions, qualified, lastQualifier, withdrawnSkipped, ctx);
  }

  return resolveScoreTie(
    items,
    activePositions,
    qualified,
    lastQualifier,
    firstEliminated,
    withdrawnSkipped,
    ctx,
  );
}

/**
 * Split a grouped ranking into its groups, in `StageGroup.index` order.
 *
 * The group ORDER matters (it is the tie-break of the cross-group seed order), so
 * it comes from `groupIndex` — never from the group's cuid, which sorts
 * arbitrarily and would make the bracket depend on row-insertion luck. A ranking
 * whose entrants carry no group, or that has only one group, cannot be cut per
 * group at all.
 */
function splitByGroup(items: RankedItem[], stageId: string): RankedItem[][] {
  const buckets = new Map<number, RankedItem[]>();
  for (const item of items) {
    const groupIndex = item.entry.groupIndex;
    if (groupIndex === null || groupIndex === undefined) {
      throw new StageError(
        "GROUPS_REQUIRED",
        `Stage ${stageId} has a TOP_K_PER_GROUP transition but its ranking is not grouped (entrant ${item.entrantId} has no group)`,
        { stageId, details: { entrantId: item.entrantId } },
      );
    }
    const bucket = buckets.get(groupIndex);
    if (bucket) bucket.push(item);
    else buckets.set(groupIndex, [item]);
  }

  if (buckets.size < 2) {
    throw new StageError(
      "GROUPS_REQUIRED",
      `Stage ${stageId} has a TOP_K_PER_GROUP transition but only ${buckets.size} group(s) — a per-group cut needs more than one`,
      { stageId, details: { groupCount: buckets.size } },
    );
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, bucket]) => bucket);
}

/**
 * Apply a stage's `transitionRule` to its ranking. Pure — no DB access, no
 * writes, safe to call from a GET.
 *
 * @throws StageError NOT_IMPLEMENTED for `kind: "ALL"` and the Phase-6 tie
 *   policies (PLAYOFF / ALL_ADVANCE).
 * @throws StageError K_EXCEEDS_ROSTER when `k` exceeds the number of ACTIVE
 *   (non-withdrawn) ranked entrants — per group for `TOP_K_PER_GROUP`.
 *   `k === activeCount` is legal: everyone still in the event advances.
 * @throws StageError ARBITER_MUST_RESOLVE when a cut falls inside a block of
 *   entrants the ranking gave the SAME rank. `details.tiedEntrantIds` lists them
 *   so the caller can offer a manual override.
 * @throws StageError GROUPS_REQUIRED for a per-group cut (or CROSS_GROUP_SNAKE
 *   seeding) over an ungrouped ranking, and PER_GROUP_CUT_REQUIRED for the mirror
 *   image — a whole-stage cut over a grouped one.
 * @throws StageError SEEDING_MAP_INVALID when an explicit `seedingMap` does not
 *   cover exactly the qualifier set.
 */
export function computeQualifiers(
  input: ComputeQualifiersInput,
): QualifierPreview {
  const { rule, ranking, stageId, nextStageId, kind } = input;

  assertImplementedRule(rule, stageId);

  const k = rule.k as number; // TOP_K / TOP_K_PER_GROUP always carry k

  const items: RankedItem[] = ranking.map((entry) => {
    const id = entrantIdOf(entry, kind);
    if (!id) {
      throw new StageError(
        "INVALID_OVERRIDES",
        `Stage ranking contains an entry without a ${kind === "team" ? "teamId" : "playerId"} — the ranking does not match the stage's entrant kind`,
        { stageId },
      );
    }
    return { entry, entrantId: id };
  });

  const previewHash = computePreviewHash({ stageId, nextStageId, rule, ranking });

  const perGroup = rule.kind === "TOP_K_PER_GROUP";

  // A whole-stage TOP_K over a GROUPED ranking is never what the arbiter meant: a
  // grouped stage is ranked per group, so rank 1 occurs once per group and the
  // first k rows of the concatenated table are simply group A's top k — a cut that
  // looks clean (the ranks differ across the group boundary) while eliminating
  // every other group outright.
  // It is arbiter-resolvable (`isArbiterResolvableStageError`): a WAM's groups
  // are drawn after its pipeline is authored, so a TOP_K authored for it can
  // meet two or more groups only here. The details carry what the dialog's
  // override needs (an explicit list of the rule's K), and the refusal names
  // the other way out: the rule edit while the next stage has no rounds.
  if (!perGroup && items.some((item) => item.entry.groupIndex !== null && item.entry.groupIndex !== undefined)) {
    throw new StageError(
      "PER_GROUP_CUT_REQUIRED",
      `Stage ${stageId} is split into groups, so its cut must be TOP_K_PER_GROUP — a whole-stage ${rule.kind} would take one group's table as the qualifier set`,
      {
        stageId,
        details: {
          kind: rule.kind,
          previewHash,
          ...(rule.k !== undefined ? { expectedQualifierCount: rule.k } : {}),
        },
      },
    );
  }

  // One block for a whole-stage cut, one per group for a per-group cut. Each block
  // is cut by the same `cutBlock` routine, so the withdrawn-skip semantics are
  // identical in both modes: withdrawn entrants never advance (they would turn a
  // real qualifier's place into a walkover), the cut is filled from the ACTIVE
  // entrants in ranking order, and the tie analysis runs at that NEW effective
  // boundary. (`withdrawn` only ever appears on individual rankings; a Team row has
  // no active flag, so team stages behave exactly as before.)
  // A WAM stage lists the players outside its cut groups (no group, or a
  // group without an active player) so the final ranking places them; the
  // cut never takes them (src/lib/stages/engines/wam-stage.ts).
  const cutItems = items.filter((item) => item.entry.outsideGroups !== true);
  const blocks = perGroup ? splitByGroup(cutItems, stageId) : [cutItems];
  const expectedQualifierCount = k * blocks.length;

  const qualifiedIds = new Set<string>();
  const withdrawnSkipped: string[] = [];
  const tiesAtCut: TieAtCut[] = [];
  const playoffs: PlayoffPlan[] = [];

  for (const block of blocks) {
    const groupEntry = block[0]?.entry;
    const result = cutBlock(block, k, {
      stageId,
      previewHash,
      expectedQualifierCount,
      policy: rule.tieAtCut,
      kind,
      ...(perGroup
        ? {
            groupIndex: groupEntry?.groupIndex ?? undefined,
            groupLabel: groupEntry?.groupLabel ?? null,
          }
        : {}),
    });
    for (const position of result.qualified) qualifiedIds.add(block[position].entrantId);
    withdrawnSkipped.push(...result.withdrawnSkipped);
    if (result.tie) tiesAtCut.push(result.tie);
    if (result.playoff) playoffs.push(result.playoff);
  }

  // One Stichkampf per pipeline, deliberately. Two groups tied at their OWN cuts
  // need two independent playoffs (their entrants compete for different seats, so
  // merging them into one mini-stage would be plainly wrong), and a pipeline
  // holding several concurrent playoff stages is not modelled: `resolveActiveStage`
  // would see two PENDING siblings and the reopen path would have to unwind an
  // arbitrary number of them. The honest answer is to say so and let the arbiter
  // resolve the cuts manually (`confirmedQualifierIds`).
  if (playoffs.length > 1) {
    throw new StageError(
      "MULTIPLE_PLAYOFFS_REQUIRED",
      `Stage ${stageId} needs ${playoffs.length} separate playoffs (groups ${playoffs
        .map((p) => p.groupIndex ?? "?")
        .join(", ")}) — only one playoff mini-stage per transition is supported, so the cuts must be resolved manually`,
      {
        stageId,
        details: {
          previewHash,
          expectedQualifierCount,
          playoffs: playoffs.map((p) => ({
            groupIndex: p.groupIndex ?? null,
            groupLabel: p.groupLabel ?? null,
            tiedEntrantIds: p.tiedEntrantIds,
            disputedSeats: p.disputedSeats,
          })),
        },
      },
    );
  }

  // Both sides stay in RANKING order (group-major for a grouped stage, i.e.
  // exactly the table the standings page shows) — the seed order is a separate
  // concern, computed by `seedingFromQualifiers` from the rule's `seeding`.
  const qualified = items
    .filter((item) => qualifiedIds.has(item.entrantId))
    .map((item) => toQualifierEntry(item.entry, kind, item.entrantId));
  // Entrants still in a playoff are neither qualified nor eliminated — showing
  // them on the "out" side of the dialog would be a lie while they are playing
  // for the seat.
  const inPlayoff = new Set(playoffs.flatMap((p) => p.tiedEntrantIds));
  const eliminated = items
    .filter(
      (item) => !qualifiedIds.has(item.entrantId) && !inPlayoff.has(item.entrantId),
    )
    .map((item) => toQualifierEntry(item.entry, kind, item.entrantId));

  // `definiteQualifierIds` spans the WHOLE stage, not just the playoff's own
  // block: for a per-group cut the other groups' qualifiers are decided too and
  // must be materialized on the next stage right away.
  const playoff: PlayoffPlan | undefined = playoffs[0]
    ? { ...playoffs[0], definiteQualifierIds: qualified.map((q) => q.entrantId) }
    : undefined;

  return {
    stageId,
    nextStageId,
    kind,
    k: qualified.length,
    ...(perGroup ? { kPerGroup: k } : {}),
    policy: rule.tieAtCut,
    seeding: rule.seeding,
    qualified,
    eliminated,
    tiesAtCut,
    withdrawnSkipped,
    // `MANUAL`/`SEEDING_MAP` are expressed over the qualifier set, which under
    // PLAYOFF is only the definite part — an explicit map sized for the full `k`
    // would be SEEDING_MAP_INVALID, which is the correct, loud answer.
    nextStageSeeding: seedingFromQualifiers(qualified, kind, rule),
    ...(playoff ? { playoff } : {}),
    previewHash,
  };
}

/**
 * Turn the qualifier set into the next stage's `StageSlot` seeding.
 *
 * The seed ORDER comes from `orderQualifiersForSeeding` (src/lib/stages/seeding.ts)
 * per the rule's `seeding` mapping; this function only numbers the result 1..k and
 * records each slot's provenance (`StageSlot.entryRank` = the entrant's rank in
 * the stage being closed, per group for a grouped stage). For a KO next stage the
 * seed order is what makes the bracket read 1v8 / 4v5 / 2v7 / 3v6 —
 * `generateBracketFromPlayerIds` treats array order as seed order.
 */
export function seedingFromQualifiers(
  qualified: QualifierEntry[],
  kind: EntrantKind,
  rule: TransitionRule,
): SeedAssignment[] {
  return orderQualifiersForSeeding(qualified, rule).map((entry, i) => ({
    seed: i + 1,
    entryRank: entry.rank,
    ...(kind === "team"
      ? { teamId: entry.entrantId }
      : { playerId: entry.entrantId }),
  }));
}

function assertImplementedRule(rule: TransitionRule, stageId: string): void {
  // All three `tieAtCut` policies execute as of Phase 6. `kind: "ALL"` is the
  // only variant left: its entry size is unknowable at authoring time (see
  // `validatePipeline` rule 7), so it needs its own design pass rather than a
  // reinterpretation as TOP_K with k = roster size.
  if (rule.kind === "ALL") {
    throw new StageError(
      "NOT_IMPLEMENTED",
      `Transition kind "${rule.kind}" is a valid configuration but not implemented yet; TOP_K / TOP_K_PER_GROUP with any tieAtCut executes today`,
      { stageId, details: { unsupported: `kind "${rule.kind}"` } },
    );
  }
}

// ─── Loading a preview from the database ───────────────────────────────────

/**
 * The stage following `stage` in the pipeline (lowest index above it).
 * Playoff mini-stages (Phase 6) are inserted between two stages, so "next" is
 * always "lowest index greater than mine", never "index + 1".
 */
export function findNextStage(stages: Stage[], stage: Stage): Stage | null {
  const later = stages
    .filter((s) => s.index > stage.index)
    .sort((a, b) => a.index - b.index);
  return later[0] ?? null;
}

/**
 * Rank a stage through its own engine, from a context the caller already
 * loaded (the `ctx` of `loadTransitionTarget`, which `isComplete` just saw).
 * Kept separate from {@link computeQualifiers} so a caller can validate a
 * submitted `previewHash` (and manual overrides) even on the
 * ARBITER_MUST_RESOLVE path, where applying the rule refuses to produce a cut.
 *
 * Deliberately does not load anything itself: the qualifiers preview and the
 * close re-use the context of their guard step, so ranking costs exactly one
 * `getStageEngine` lookup and one `rankStage` call on that very object.
 */
export async function rankStageFromContext(ctx: StageContext): Promise<StageRanking> {
  return getStageEngine(ctx.stage.pairingSystem).rankStage(ctx);
}

// ─── executeTransition ─────────────────────────────────────────────────────

export interface ExecuteTransitionInput {
  /** The stage being closed. */
  stage: { id: string; status: StageStatus; rounds: number };
  /** The stage the qualifiers enter. Stays PENDING — see the module doc. */
  nextStage: { id: string };
  seeding: SeedAssignment[];
  /**
   * APPEND to a partially-seeded next stage instead of refusing to touch it.
   *
   * Set when a **playoff** mini-stage closes: the definite qualifiers were
   * already materialized on the real next stage when the playoff was inserted, so
   * the playoff's winners join them rather than replacing them. Seeds continue
   * after the highest existing seed, so `@@unique([stageId, seed])` holds and the
   * bracket order stays "definite qualifiers first, playoff winners last" — which
   * is exactly right: they finished below the entrants above the cut.
   */
  append?: boolean;
}

export interface ExecuteTransitionResult {
  slotsCreated: number;
  /** True when the next stage already held its roster (retried close). */
  alreadyApplied: boolean;
}

/**
 * Persist a transition. Call inside the caller's `$transaction` so slots and
 * the stage flip commit together.
 *
 * Idempotent: if the next stage already has slots, nothing is written (the
 * closing stage is still flipped to COMPLETED if a previous run left it ACTIVE,
 * so a half-applied close heals instead of blocking forever).
 */
export async function executeTransition(
  tx: StageExecutor,
  input: ExecuteTransitionInput,
): Promise<ExecuteTransitionResult> {
  const { stage, nextStage, seeding, append } = input;

  if (seeding.length === 0) {
    throw new StageError(
      "INVALID_OVERRIDES",
      "Refusing to transition into a stage with zero entrants",
      { stageId: stage.id },
    );
  }

  if (append) {
    const existingSlots = await tx.stageSlot.findMany({
      where: { stageId: nextStage.id },
      select: { seed: true, playerId: true, teamId: true },
    });
    const existingIds = new Set(
      existingSlots.map((slot) => slotEntrantId(slot) ?? ""),
    );
    const incomingIds = seeding.map((slot) => slotEntrantId(slot) ?? "");
    const alreadyThere = incomingIds.filter((id) => existingIds.has(id));

    if (alreadyThere.length === incomingIds.length) {
      // Retried close — the winners are already seeded. Heal the status only.
      await markStageCompleted(tx, stage);
      return { slotsCreated: 0, alreadyApplied: true };
    }
    if (alreadyThere.length > 0) {
      // Half of the winners are seeded and half are not: that cannot come from a
      // retry (the createMany is atomic) and merging the rest would produce a
      // roster nobody confirmed.
      throw new StageError(
        "INVALID_OVERRIDES",
        `Stage ${nextStage.id} already holds ${alreadyThere.length} of ${incomingIds.length} entrants this transition wants to append — refusing a partial merge`,
        { stageId: stage.id, details: { alreadyThere } },
      );
    }

    const maxSeed = existingSlots.reduce((max, slot) => Math.max(max, slot.seed), 0);
    await tx.stageSlot.createMany({
      data: seeding.map((slot, i) => ({
        stageId: nextStage.id,
        seed: maxSeed + i + 1,
        entryRank: slot.entryRank,
        ...slotEntrantRef(slot),
      })),
    });
    await markStageCompleted(tx, stage);
    return { slotsCreated: seeding.length, alreadyApplied: false };
  }

  const existing = await tx.stageSlot.count({ where: { stageId: nextStage.id } });
  if (existing > 0) {
    // Already materialized. Only heal the stage status; never touch the roster
    // (a reopen is the way to change it).
    await markStageCompleted(tx, stage);
    return { slotsCreated: 0, alreadyApplied: true };
  }

  await tx.stageSlot.createMany({
    data: seeding.map((slot) => ({
      stageId: nextStage.id,
      seed: slot.seed,
      entryRank: slot.entryRank,
      ...slotEntrantRef(slot),
    })),
  });

  await markStageCompleted(tx, stage);

  return { slotsCreated: seeding.length, alreadyApplied: false };
}

// `revertTransition` lives in ./revert-transition.ts (no engine imports): the
// round deletion's pipeline reset reuses it (review finding 3).
export { revertTransition, type RevertTransitionInput } from "./revert-transition";
