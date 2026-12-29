import type { TiebreakType } from "@/generated/prisma/client";
import { nextPowerOf2, standardBracketSeeding } from "@/lib/knockout/bracket";
import { slotEntrantId } from "@/lib/stages/slot-entrant";

/**
 * Pure model behind the arbiter's stage-transition UX (Phase 9,
 * docs/plans/multi-stage-pipeline.md §Transition flow (arbiter)).
 *
 * Same split as the wizard builder (stage-builder-model.ts): every decision the
 * dialog and the stepper make — which rows sit above the cut line, which ones
 * are highlighted amber and why, what the next stage's first round would look
 * like, whether a manual override is complete, and what a 409 means — is a pure
 * function here, and the components are thin renderers over it. This repo has no
 * jsdom, so the interaction semantics are only testable this way.
 *
 * The response shapes mirror the three transition routes 1:1
 * (src/app/api/tournaments/[id]/stages/[stageId]/{qualifiers,close,reopen}).
 * They are declared here rather than imported from the server modules so the
 * client bundle never pulls in Prisma/db code.
 */

// ─── Wire shapes ───────────────────────────────────────────────────────────

export type TieAtCutPolicy = "TIEBREAK" | "PLAYOFF" | "ALL_ADVANCE";
export type SeedingMode =
  | "PRESERVE_RANK"
  | "CROSS_GROUP_SNAKE"
  | "SEEDING_MAP"
  | "MANUAL";

export interface RankingRow {
  playerId?: string;
  teamId?: string;
  rank: number;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  group?: string | null;
  groupIndex?: number | null;
  groupLabel?: string | null;
  withdrawn?: boolean;
  /**
   * WAM stage: the entrant is in no group of the cut (`StageRankingEntry
   * .outsideGroups`) — in no group's quota, never a qualifier of the cut.
   */
  outsideGroups?: boolean;
}

export interface QualifierRow {
  entrantId: string;
  rank: number;
  score: number;
  withdrawn?: true;
  groupIndex?: number | null;
  groupLabel?: string | null;
}

export interface TieAtCutBlock {
  score: number;
  entrantIds: string[];
  qualifiedEntrantIds: string[];
  eliminatedEntrantIds: string[];
  decidedBy: TiebreakType | null;
  groupIndex?: number;
  groupLabel?: string | null;
}

export interface SeedRow {
  seed: number;
  entryRank: number;
  playerId?: string;
  teamId?: string;
}

export interface PlayoffPlanRow {
  tiedEntrantIds: string[];
  disputedSeats: number;
  definiteQualifierIds: string[];
  expectedQualifierCount: number;
  pairingSystem: "KNOCKOUT" | "ROUND_ROBIN" | "KNOCKOUT_TEAM";
  cutRank: number;
  score: number;
  groupIndex?: number;
  groupLabel?: string | null;
}

export interface StageRef {
  id: string;
  index: number;
  name: string;
  pairingSystem?: string;
}

/** `GET .../qualifiers` 200 body. */
export interface QualifierPreviewResponse {
  stageId: string;
  nextStageId: string;
  kind: "individual" | "team";
  k: number;
  kPerGroup?: number;
  policy: TieAtCutPolicy;
  seeding: SeedingMode;
  qualified: QualifierRow[];
  eliminated: QualifierRow[];
  tiesAtCut: TieAtCutBlock[];
  withdrawnSkipped: string[];
  nextStageSeeding: SeedRow[];
  playoff?: PlayoffPlanRow;
  previewHash: string;
  stage: StageRef;
  nextStage: StageRef;
  rule: { kind: string; k?: number; seeding: SeedingMode; tieAtCut: TieAtCutPolicy };
  ranking: RankingRow[];
}

/**
 * `GET .../qualifiers` 409 body for the three codes an arbiter can escape with a
 * manual qualifier list. The route echoes the ranking, the rule and the error's
 * `details` (which carry `previewHash` + `expectedQualifierCount`), so the dialog
 * can offer the override without a second request.
 */
export interface QualifierPreviewConflict {
  code: string;
  error: string;
  details?: {
    previewHash?: string;
    expectedQualifierCount?: number;
    tiedEntrantIds?: string[];
    cutRank?: number;
    groupIndex?: number | null;
    groupLabel?: string | null;
    playoffs?: {
      groupIndex: number | null;
      groupLabel: string | null;
      tiedEntrantIds: string[];
      disputedSeats: number;
    }[];
  };
  ranking?: RankingRow[];
  rule?: QualifierPreviewResponse["rule"];
  stage?: StageRef;
  nextStage?: StageRef;
}

// ─── Error-code classification ─────────────────────────────────────────────

/**
 * What the dialog does with a non-2xx transition response.
 *
 * - `refetch` — the basis moved under us (a corrected result, a new round, a
 *   racing arbiter). The preview is re-fetched and the arbiter confirms again;
 *   never a silent retry of the close, which would transition a field nobody saw.
 * - `override` — the pipeline cannot resolve this cut on its own. The dialog
 *   switches into MANDATORY override mode; the escape is an explicit,
 *   re-validated qualifier list (all three codes are escaped identically, see
 *   the close route's comment).
 * - `invalidOverride` — the submitted list was rejected; stay in override mode.
 * - `fatal` — nothing the dialog can fix (no next stage, unwired rule variant,
 *   500). Show the server's sentence and let the arbiter close the dialog.
 */
export type TransitionFailureMode =
  | "refetch"
  | "override"
  | "invalidOverride"
  | "fatal";

const REFETCH_CODES = new Set([
  "STAGE_STALE_PREVIEW",
  "STAGE_STATE_CHANGED",
  "STAGE_TRANSITION_CONFLICT",
]);

const OVERRIDE_CODES = new Set([
  "STAGE_ARBITER_MUST_RESOLVE",
  "STAGE_MULTIPLE_PLAYOFFS_REQUIRED",
  "STAGE_TEAM_PLAYOFF_UNSUPPORTED",
  "STAGE_PER_GROUP_CUT_REQUIRED",
]);

export function transitionFailureMode(code: string | undefined): TransitionFailureMode {
  if (code && REFETCH_CODES.has(code)) return "refetch";
  if (code && OVERRIDE_CODES.has(code)) return "override";
  if (code === "STAGE_INVALID_OVERRIDES") return "invalidOverride";
  return "fatal";
}

// ─── The cut table ─────────────────────────────────────────────────────────

export interface CutRow {
  entrantId: string;
  rank: number;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  groupIndex: number | null;
  groupLabel: string | null;
  /** Above the cut line in the CURRENT view (preview or override selection). */
  qualified: boolean;
  /** `Player.active === false` — never a qualifier unless an arbiter says so. */
  withdrawn: boolean;
  /** This withdrawal actually promoted somebody (`withdrawnSkipped`). */
  promotedSomebody: boolean;
  /** Member of a shared-rank block straddling the cut. */
  tie: { decidedBy: TiebreakType | null; groupLabel: string | null } | null;
  /** Draw the cut line under this row (last qualifier of its group/stage). */
  cutAfter: boolean;
  /** In a PLAYOFF plan: this entrant plays the Stichkampf. */
  inPlayoff: boolean;
  /** WAM: in no group of the cut (no group's quota). */
  outsideGroups: boolean;
}

function entrantIdOf(row: RankingRow, kind: "individual" | "team"): string {
  return slotEntrantId(row, kind) ?? "";
}

/**
 * The full stage table in ranking order, annotated with everything the dialog
 * paints: which side of the cut a row is on, where the line is drawn, which rows
 * are amber (and which tiebreak decided them), which withdrawals promoted
 * somebody and which entrants a Stichkampf would involve.
 *
 * A GROUPED stage is ranked per group, so "rank 1" occurs once per group; rows
 * are ordered (group, rank) and the cut line is drawn per group — a single line
 * would be a lie about a `TOP_K_PER_GROUP` cut.
 *
 * `qualifiedIds` is a parameter rather than read off the preview so the same
 * function renders the arbiter's in-progress override selection.
 */
export function buildCutRows(args: {
  ranking: RankingRow[];
  kind: "individual" | "team";
  qualifiedIds: ReadonlySet<string>;
  tiesAtCut?: TieAtCutBlock[];
  withdrawnSkipped?: string[];
  playoff?: PlayoffPlanRow | null;
}): CutRow[] {
  const { ranking, kind, qualifiedIds } = args;
  const skipped = new Set(args.withdrawnSkipped ?? []);
  const playoffIds = new Set(args.playoff?.tiedEntrantIds ?? []);

  const tieOf = new Map<string, { decidedBy: TiebreakType | null; groupLabel: string | null }>();
  for (const block of args.tiesAtCut ?? []) {
    for (const id of block.entrantIds) {
      tieOf.set(id, { decidedBy: block.decidedBy, groupLabel: block.groupLabel ?? null });
    }
  }
  // A playoff block is a tie at the cut too — it just has no deciding tiebreak.
  for (const id of playoffIds) {
    if (!tieOf.has(id)) {
      tieOf.set(id, { decidedBy: null, groupLabel: args.playoff?.groupLabel ?? null });
    }
  }

  const rows: CutRow[] = ranking.map((entry) => {
    const entrantId = entrantIdOf(entry, kind);
    return {
      entrantId,
      rank: entry.rank,
      score: entry.score,
      tiebreaks: entry.tiebreaks ?? [],
      groupIndex: entry.groupIndex ?? null,
      groupLabel: entry.groupLabel ?? null,
      qualified: qualifiedIds.has(entrantId),
      withdrawn: entry.withdrawn === true,
      promotedSomebody: skipped.has(entrantId),
      tie: tieOf.get(entrantId) ?? null,
      cutAfter: false,
      inPlayoff: playoffIds.has(entrantId),
      outsideGroups: entry.outsideGroups === true,
    };
  });

  rows.sort((a, b) => {
    const ga = a.groupIndex ?? 0;
    const gb = b.groupIndex ?? 0;
    if (ga !== gb) return ga - gb;
    return a.rank - b.rank;
  });

  // Cut line: after the LAST qualifier of each group (or of the whole stage when
  // ungrouped). Derived, never trusted from the payload — the override mode moves
  // it while the arbiter clicks.
  //
  // Deliberately "last qualifier", not "first row whose successor is not a
  // qualifier": a withdrawn entrant ranked inside the qualifying block (never a
  // qualifier, but still shown in place) would otherwise split the block and draw
  // two cut lines for one cut. Same for an arbiter's override that skips a row.
  const lastQualifier = new Map<number, number>();
  rows.forEach((row, i) => {
    if (row.qualified) lastQualifier.set(row.groupIndex ?? 0, i);
  });
  for (const index of lastQualifier.values()) rows[index].cutAfter = true;
  return rows;
}

/** Qualifier ids of a preview: the definite ones under PLAYOFF, all of them otherwise. */
export function previewQualifiedIds(preview: QualifierPreviewResponse): Set<string> {
  return new Set(preview.qualified.map((q) => q.entrantId));
}

/** The three outcomes a stage table splits into. */
export interface TransitionCounts {
  /** Through, decided. */
  qualified: number;
  /** Playing a Stichkampf for the remaining seat(s) — neither through nor out. */
  playoff: number;
  eliminated: number;
}

/**
 * Split the stage table into definite qualifiers, playoff participants and
 * eliminated entrants (M7).
 *
 * Under `tieAtCut: "PLAYOFF"` the preview's `qualified` list holds only the
 * DEFINITE part, so "everyone else is eliminated" counted the tied entrants —
 * the people about to play the Stichkampf — as knocked out, in the very dialog
 * that inserts it. Their outcome is not decided; they get their own number.
 */
export function transitionCounts(args: {
  rows: readonly CutRow[];
  /** Empty in preview mode — the rows already carry `qualified`. */
  qualifiedIds?: ReadonlySet<string>;
}): TransitionCounts {
  const isQualified = (row: CutRow) =>
    args.qualifiedIds ? args.qualifiedIds.has(row.entrantId) : row.qualified;

  let qualified = 0;
  let playoff = 0;
  for (const row of args.rows) {
    if (isQualified(row)) qualified += 1;
    // A definite qualifier is never also a playoff participant, but an override
    // selection can pick one of the tied entrants — then they count as through.
    else if (row.inPlayoff) playoff += 1;
  }
  return { qualified, playoff, eliminated: args.rows.length - qualified - playoff };
}

/**
 * How many ids a confirmation list must carry.
 *
 * NOT `rule.k`: a `TOP_K_PER_GROUP` cut advances k out of EVERY group, an
 * ALL_ADVANCE tie widens the cut, and under PLAYOFF `preview.k` counts only the
 * definite qualifiers. The server reports the total in `playoff
 * .expectedQualifierCount` / the error's `details`, and `preview.k` is already
 * the total for every other case.
 */
export function expectedQualifierCount(
  source:
    | { playoff?: PlayoffPlanRow; k: number }
    | { details?: { expectedQualifierCount?: number } },
): number {
  if ("k" in source) return source.playoff?.expectedQualifierCount ?? source.k;
  return source.details?.expectedQualifierCount ?? 0;
}

/**
 * Default override selection: the first `expected` ACTIVE entrants in ranking
 * order (grouped stages: per group, so the default is the computed cut itself).
 *
 * Withdrawn entrants are skipped exactly as `computeQualifiers` skips them —
 * offering them pre-selected would invite a close that the server then rejects.
 */
export function defaultOverrideSelection(rows: CutRow[], expected: number): Set<string> {
  const byGroup = new Map<number, CutRow[]>();
  for (const row of rows) {
    // A WAM entrant outside the cut's groups is never part of the computed cut.
    if (row.outsideGroups) continue;
    const key = row.groupIndex ?? 0;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key)!.push(row);
  }
  const groups = [...byGroup.keys()].sort((a, b) => a - b);
  const perGroup = Math.max(1, Math.floor(expected / Math.max(1, groups.length)));
  const selected = new Set<string>();
  for (const group of groups) {
    let taken = 0;
    for (const row of byGroup.get(group)!) {
      if (selected.size >= expected) break;
      if (taken >= perGroup && groups.length > 1) break;
      if (row.withdrawn) continue;
      selected.add(row.entrantId);
      taken++;
    }
  }
  return selected;
}

/** Toggle one row's qualified/unqualified state (returns a new set). */
export function toggleQualifier(
  selected: ReadonlySet<string>,
  entrantId: string,
): Set<string> {
  const next = new Set(selected);
  if (next.has(entrantId)) next.delete(entrantId);
  else next.add(entrantId);
  return next;
}

/** One group's share of an override selection, under a per-group cut. */
export interface OverrideGroupStatus {
  groupIndex: number | null;
  groupLabel: string | null;
  selected: number;
  expected: number;
  ok: boolean;
}

export interface OverrideStatus {
  selected: number;
  expected: number;
  /**
   * Exactly the expected number selected AND every group's quota met — the only
   * state `close` accepts.
   */
  ok: boolean;
  /**
   * Per-group counters for a `TOP_K_PER_GROUP` cut; empty for an ungrouped stage
   * (and for a grouped one whose total does not divide evenly, where there is no
   * per-group quota to state).
   */
  groups: OverrideGroupStatus[];
}

/**
 * State of an override selection.
 *
 * The **total** is not enough under a per-group cut (M6): "top 2 of each of four
 * groups" is eight ids, and eight ids all taken from group A satisfies the count
 * while building a bracket three groups are missing from. So when `rows` are
 * supplied and the stage is grouped, each group gets its own counter and `ok`
 * demands all of them — mirroring `validateOverrideGroupQuotas` on the server,
 * which rejects the very same list. Called without `rows` (the pre-M6 signature)
 * it is exactly the old count check.
 */
export function overrideStatus(
  selected: ReadonlySet<string>,
  expected: number,
  rows: readonly CutRow[] = [],
  quota?: OverrideQuota | null,
): OverrideStatus {
  const groups = overrideGroupStatuses(rows, selected, expected, quota ?? null);
  return {
    selected: selected.size,
    expected,
    ok: selected.size === expected && groups.every((group) => group.ok),
    groups,
  };
}

/**
 * The per-group quota the server applies to a confirmation list
 * (`validateOverrideGroupQuotas` via `planStageClose`): only under a
 * `TOP_K_PER_GROUP` rule with a numeric k. `expectedByGroup` is the computed
 * cut's share per group (keyed by `groupIndex`, 0 when ungrouped), which the
 * server demands when the list confirms a decided cut — under ALL_ADVANCE a
 * tied group sends more than k; without it every group owes k.
 */
export interface OverrideQuota {
  kPerGroup: number;
  expectedByGroup?: ReadonlyMap<number, number>;
}

/**
 * The quota of a preview (decided cut: the computed shape; PLAYOFF: k per
 * group) or of a mandatory-override 409 (k per group), mirroring the branches
 * of `planStageClose`. `null` when the rule has no per-group shape.
 */
export function overrideQuotaOf(
  source:
    | (Pick<QualifierPreviewResponse, "rule" | "qualified" | "playoff"> & Partial<Pick<QualifierPreviewResponse, "ranking" | "kind">>)
    | Pick<QualifierPreviewConflict, "rule">,
): OverrideQuota | null {
  const rule = source.rule;
  if (!rule || rule.kind !== "TOP_K_PER_GROUP" || typeof rule.k !== "number") return null;
  if (!("qualified" in source) || source.playoff) return { kPerGroup: rule.k };
  // A qualifier's group as the table rows have it (the rows the gate counts).
  const groupOf = new Map<string, number | null | undefined>();
  for (const row of source.ranking ?? []) groupOf.set(entrantIdOf(row, source.kind ?? "individual"), row.groupIndex);
  const expectedByGroup = new Map<number, number>();
  for (const entry of source.qualified) {
    const key = (groupOf.has(entry.entrantId) ? groupOf.get(entry.entrantId) : entry.groupIndex) ?? 0;
    expectedByGroup.set(key, (expectedByGroup.get(key) ?? 0) + 1);
  }
  return { kPerGroup: rule.k, expectedByGroup };
}

function overrideGroupStatuses(
  rows: readonly CutRow[],
  selected: ReadonlySet<string>,
  expected: number,
  quota: OverrideQuota | null,
): OverrideGroupStatus[] {
  const byGroup = new Map<number, OverrideGroupStatus>();
  for (const row of rows) {
    // Server rule: a WAM entrant outside the cut's groups fills no group's
    // quota (it is not counted into group 0).
    if (row.outsideGroups) continue;
    const key = row.groupIndex ?? 0;
    let group = byGroup.get(key);
    if (!group) {
      group = {
        groupIndex: row.groupIndex,
        groupLabel: row.groupLabel,
        selected: 0,
        expected: 0,
        ok: true,
      };
      byGroup.set(key, group);
    }
    if (selected.has(row.entrantId)) group.selected += 1;
  }

  const groups = [...byGroup.values()].sort(
    (a, b) => (a.groupIndex ?? 0) - (b.groupIndex ?? 0),
  );
  if (quota) {
    // The server's own rule, group by group.
    if (groups.length < 2) return [];
    for (const group of groups) {
      const key = group.groupIndex ?? 0;
      group.expected = quota.expectedByGroup ? (quota.expectedByGroup.get(key) ?? 0) : quota.kPerGroup;
      group.ok = group.selected === group.expected;
    }
    return groups;
  }
  // An ungrouped stage has one bucket and no per-group rule; an uneven split
  // means the pipeline is not doing a `TOP_K_PER_GROUP` cut at all.
  if (groups.length < 2 || expected % groups.length !== 0) return [];

  const perGroup = expected / groups.length;
  for (const group of groups) {
    group.expected = perGroup;
    group.ok = group.selected === perGroup;
  }
  return groups;
}

/**
 * Withdrawn entrants the arbiter has picked anyway.
 *
 * Allowed on purpose — the server accepts them (`resolveConfirmedQualifiers`
 * only checks membership) and an arbiter may well know that a player who was
 * marked withdrawn is in fact playing the final. But it is never what the cut
 * would have done (`computeQualifiers` skips them), so it is surfaced as a
 * warning rather than left to be discovered in the bracket.
 */
export function withdrawnSelections(
  rows: readonly CutRow[],
  selected: ReadonlySet<string>,
): CutRow[] {
  return rows.filter((row) => row.withdrawn && selected.has(row.entrantId));
}

/**
 * Does the arbiter's selection differ from what the pipeline computed? Drives the
 * confirm dialog (and matches the close route's `arbiterResolvedTie` audit flag,
 * which compares the same two lists).
 */
export function selectionDiffersFromPreview(
  selected: ReadonlySet<string>,
  preview: QualifierPreviewResponse,
): boolean {
  const computed = previewQualifiedIds(preview);
  if (computed.size !== selected.size) return true;
  for (const id of computed) if (!selected.has(id)) return true;
  return false;
}

// ─── Next-stage preview ────────────────────────────────────────────────────

export interface BracketPairPreview {
  /** 1-based seeds, `null` on the bye side. */
  seedA: number;
  seedB: number | null;
  entrantA: string;
  entrantB: string | null;
}

/**
 * First-round pairs of the next stage, from the preview's own seed order.
 *
 * Uses the very generator the bracket is built with
 * (`standardBracketSeeding`, src/lib/knockout/bracket.ts) rather than
 * re-deriving the pairing rule, so the "1–8, 4–5, …" the arbiter confirms is
 * literally what `generateBracketFromPlayerIds` will produce — including an
 * ALL_ADVANCE roster padded to `nextPowerOf2`, whose byes go to the top seeds.
 */
export function bracketPairsFromSeeding(seeding: SeedRow[]): BracketPairPreview[] {
  const ordered = [...seeding].sort((a, b) => a.seed - b.seed);
  const ids = ordered.map((slot) => slotEntrantId(slot) ?? "");
  return standardBracketSeeding(ids.length).map(([a, b]) => ({
    seedA: a + 1,
    seedB: b === null ? null : b + 1,
    entrantA: ids[a],
    entrantB: b === null ? null : ids[b],
  }));
}

/** Padded bracket size for an ALL_ADVANCE (or otherwise non-pow2) roster. */
export function bracketSizeFor(entrantCount: number): number {
  return nextPowerOf2(entrantCount);
}

/**
 * True when the roster the cut produced is wider than the rule's `k` — i.e. an
 * `ALL_ADVANCE` tie let a whole shared-rank block through and the bracket has to
 * grow. `bracketSizeFor` then names the padded size and the byes.
 */
export function isEnlargedBracket(preview: QualifierPreviewResponse): boolean {
  const k = preview.rule.k;
  if (preview.policy !== "ALL_ADVANCE" || typeof k !== "number") return false;
  const expected = preview.kPerGroup === undefined ? k : k * bracketGroupCount(preview);
  return preview.qualified.length > expected;
}

function bracketGroupCount(preview: QualifierPreviewResponse): number {
  const groups = new Set(preview.ranking.map((row) => row.groupIndex ?? 0));
  return Math.max(1, groups.size);
}

// ─── Stepper ───────────────────────────────────────────────────────────────

export interface StepperStage {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff: boolean;
  roundCount: number;
}

export interface StepperItem extends StepperStage {
  /** The stage rounds are currently generated into. */
  current: boolean;
  /**
   * A reopen is offerable: the stage is COMPLETED and everything behind it is
   * still unplayed. The API re-checks this inside its write transaction — this
   * flag only decides whether the affordance is worth showing.
   */
  canReopen: boolean;
}

/**
 * Stepper items in index order.
 *
 * `canReopen` mirrors the reopen route's precondition: the stage is COMPLETED
 * and the stage(s) behind it — the real next stage, plus an inserted Stichkampf —
 * have no rounds. Anything already played is a 409 there, so offering the button
 * would only produce an error toast.
 */
export function buildStepperItems(
  stages: StepperStage[],
  activeStageId: string | null,
  opts: { readOnly?: boolean } = {},
): StepperItem[] {
  const ordered = [...stages].sort((a, b) => a.index - b.index);
  return ordered.map((stage, i) => {
    const behind = ordered.slice(i + 1);
    // "Everything behind it is unplayed" is deliberately the whole tail, not
    // just the immediate successor: a reopen deletes an inserted playoff AND
    // drops the real next stage's partial roster, so a played round anywhere
    // downstream makes the undo unsafe.
    const downstreamPlayed = behind.some((s) => s.roundCount > 0);
    return {
      ...stage,
      current: stage.id === activeStageId,
      canReopen:
        !opts.readOnly &&
        stage.status === "COMPLETED" &&
        behind.length > 0 &&
        !downstreamPlayed,
    };
  });
}

/** A single-stage tournament renders no stepper at all — zero DOM change. */
export function showStepper(stages: StepperStage[]): boolean {
  return stages.length > 1;
}
