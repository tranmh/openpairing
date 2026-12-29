/**
 * Multi-stage pipeline suggestions for the create-tournament wizard.
 *
 * Sibling of `round-suggestion.ts`: same idea (advisory, pre-fills the
 * builder, arbiter can always override or dismiss), but instead of a single
 * round count it proposes a whole pipeline — a Swiss/Round-Robin qualifier
 * feeding a decisive knockout or placement bracket. Pure function, no DB, no
 * hardcoded locale strings: the rationale is a translation key + params that
 * the UI renders later (see `docs/plans/multi-stage-pipeline.md`, "Suggestion
 * assistant").
 *
 * This module is deliberately independent of `src/lib/knockout/` (which owns
 * bracket seeding) — it only needs the *size* of a knockout bracket, not its
 * seeding, so the power-of-two helper is reimplemented locally rather than
 * imported.
 *
 * Two modes, selected by whether `opts.totalRounds` is given:
 *
 * - **Unbounded** (no `totalRounds`): derive a single sensible split per
 *   preset from the field size alone (half-field KO size heuristic +
 *   log2-floor Swiss rounds). Unchanged from before budgets existed, so
 *   existing callers see no difference.
 * - **Budgeted** (`totalRounds` given): `totalRounds` is a hard cap on each
 *   split's stage rounds AND actively drives the split — we enumerate every
 *   plausible KO size, set swissRounds = totalRounds - koRounds (so every
 *   candidate spends the *entire* budget, never leaving rounds idle), and
 *   rank the results by a quality score (see `swissSplitScore`), returning
 *   the best few per preset family.
 */

import { suggestSwissRounds } from "./round-suggestion";

/** A single stage inside a suggested multi-stage pipeline. */
export interface SuggestedStage {
  system: "SWISS" | "ROUND_ROBIN" | "KNOCKOUT" | "PLACEMENT_BRACKET";
  rounds: number;
  /** Number of groups this stage is split into (ROUND_ROBIN "groups" stage only). */
  groupCount?: number;
  /** Total players advancing out of this stage (Swiss qualifier / groups stage). */
  advanceCount?: number;
  /** Players advancing per group (ROUND_ROBIN "groups" stage only). */
  advancePerGroup?: number;
}

/** One ranked multi-stage pipeline suggestion. */
export interface PipelineSuggestion {
  preset: "SWISS_TO_KO" | "GROUPS_TO_KO" | "SWISS_TO_PLACEMENT";
  stages: SuggestedStage[];
  totalRounds: number;
  /** i18n key, e.g. "suggestion.swissToKo" — never a hardcoded locale string. */
  rationaleKey: string;
  rationaleParams: Record<string, string | number>;
}

export interface SuggestPipelineOptions {
  /**
   * Hard round budget for the whole pipeline. When given, it drives the
   * split (see module doc, "Budgeted") — every returned suggestion's stage
   * rounds sum to exactly totalRounds where possible, and candidates are
   * ranked by quality rather than filtered against a single heuristic
   * split. When omitted, totals are derived from the field size alone (see
   * "Unbounded").
   */
  totalRounds?: number;
  /** Team event (SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM) — only changes the
   * rationale key suffix so i18n can render team-specific copy ("Mannschaften"
   * vs "Anmeldungen"); the underlying round/size math is identical for teams
   * and individuals. */
  teams?: boolean;
}

// ─── Tuning constants ───────────────────────────────────

/**
 * KO/placement bracket sizes considered when a round budget is given.
 * Unlike the unbounded heuristic (which clamps to [4, 16] — see
 * `koSizeFor`), a tight budget may only afford a single final round, so 2
 * (a straight Swiss-then-final) is included here as a valid fallback.
 */
const BUDGETED_KO_SIZES = [2, 4, 8, 16] as const;

/**
 * Minimum Swiss rounds for a qualifier to be worth running at all: below 2
 * rounds every player's "result" is a single game (or a bye), which doesn't
 * separate a field enough to make any top-koSize cut meaningful — it's
 * barely different from a random draw. This used to also be enforced as a
 * hard `swissRounds >= ceil(log2(n))` floor; that's now a *soft* signal (see
 * `swissSplitScore`) so a tight budget can still produce a valid, if
 * imperfect, suggestion instead of none at all.
 */
const MIN_QUALIFIER_ROUNDS = 2;

/** Best-N splits kept per preset family once a budget is given. */
const MAX_SPLITS_PER_FAMILY = 3;

/**
 * Exponent applied to the "coverage" quality signal (swissRounds relative to
 * ceil(log2(registrationCount))) before multiplying by koRounds, in
 * `swissSplitScore`. See that function for why this has to be a *product*
 * (not a weighted sum) and the worked example that pinned this value.
 */
const COVERAGE_EXPONENT = 1.5;

// ─── Math helpers ───────────────────────────────────────

/** Largest power of two <= n (0 for n <= 0). Mirrors knockout/bracket.ts's
 * `nearestPowerOf2`, reimplemented here to keep this module independent of
 * src/lib/knockout/. */
function nearestPowerOf2(n: number): number {
  if (n <= 0) return 0;
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/**
 * KO (or placement bracket) size for the *unbounded* heuristic: the largest
 * power of two <= half the field, clamped to [4, 16] so club events never
 * end up with a 1- or 2-player "final" (too small to be worth its own
 * stage) or a 32+-player bracket (too long for a follow-on stage). Lands on
 * 8 for most mid-size fields, which matches common club practice.
 */
function koSizeFor(registrationCount: number): number {
  const half = Math.floor(registrationCount / 2);
  return clamp(nearestPowerOf2(half), 4, 16);
}

/**
 * Swiss rounds for the qualifier stage, unbounded heuristic.
 *
 * `suggestSwissRounds` (round-suggestion.ts) sizes a single-stage Swiss
 * event: it needs ~ceil(log2(n)) rounds to separate the field, plus a
 * buffer so a single overall winner also emerges at the very top. A
 * qualifier doesn't need that buffer — the KO/placement stage that follows
 * takes over deciding the winner — so it only needs enough rounds to make a
 * top-koSize cut meaningful: ceil(log2(registrationCount)), floored at 3
 * (matching suggestSwissRounds's own minimum).
 *
 * We still reuse suggestSwissRounds, as an upper bound: a qualifier should
 * never get *more* rounds than we'd recommend for the equivalent
 * single-stage event.
 */
function qualifierSwissRounds(registrationCount: number): number {
  const minimumForMeaningfulCut = Math.max(
    3,
    Math.ceil(Math.log2(registrationCount)),
  );
  return Math.min(minimumForMeaningfulCut, suggestSwissRounds(registrationCount));
}

function rationaleKeyFor(
  base: string,
  teams: boolean | undefined,
  budgeted: boolean,
): string {
  return `suggestion.${base}${teams ? "Teams" : ""}${budgeted ? ".withBudget" : ""}`;
}

// ─── Swiss/placement qualifier splits ───────────────────

interface SwissSplit {
  koSize: number;
  koRounds: number;
  swissRounds: number;
  totalRounds: number;
}

/**
 * Quality score for a (swissRounds, koRounds) split under a fixed budget,
 * used only to rank candidates against each other — never to reject one
 * (rejection is `swissRounds >= MIN_QUALIFIER_ROUNDS` and `koSize <
 * registrationCount`, checked by the caller).
 *
 * quality = coverage ** COVERAGE_EXPONENT * koRounds
 *
 * - `coverage` = min(swissRounds / ceil(log2(N)), 1): how close the
 *   qualifier is to the round count that would fully seed a fair cut,
 *   capped at 1 (extra rounds beyond the log2 floor don't earn extra
 *   credit — this replaces the old *hard* `swissRounds >= ceil(log2(n))`
 *   floor with a soft signal, per the spec update).
 * - `koRounds` (= log2(koSize)) rewards a bigger bracket directly: more
 *   players get a real shot at the decisive stage, which is this feature's
 *   whole point.
 *
 * This has to be a *product*, not a weighted sum: under a fixed budget,
 * `swissRounds = totalRounds - koRounds`, so stepping to the next KO size
 * (2→4→8→16) always costs exactly 1 Swiss round and always gains exactly 1
 * KO round. That makes both coverage's *decrease* per step and koRounds's
 * *increase* per step constant — so any weighted **sum** of the two is a
 * straight line in the step index and can only ever be monotonic (favoring
 * the smallest koSize, or the largest, depending on the weights, but never
 * an interior "sweet spot"). A first attempt at `0.6*coverage +
 * 0.4*(koRounds/4)` confirmed this: for registrationCount=27, budget=6 it
 * ranked koSize=2 first (score 0.70) ahead of koSize=4 (0.68) — the
 * opposite of what a sensible pipeline suggestion should recommend (a
 * single-game "final" isn't a meaningful decisive stage). A product does
 * have an interior maximum, because coverage's multiplicative *penalty* on
 * a too-small koRounds compounds, and the `**1.5` exponent tunes how
 * sharply thin qualifiers get penalized relative to bracket size. Worked
 * example (registrationCount=27, ceil(log2(27))=5):
 *   - budget=6: koSize=4 → 0.8**1.5 * 2 ≈ 1.431 (Swiss4+KO4, top),
 *     koSize=8 → 0.6**1.5 * 3 ≈ 1.394 (Swiss3+KO8, close 2nd),
 *     koSize=16 → 0.4**1.5 * 4 ≈ 1.012, koSize=2 → 1**1.5 * 1 = 1.0.
 *   - budget=7: koSize=8 → 0.8**1.5 * 3 ≈ 2.147 (Swiss4+KO8, now *outranks*
 *     koSize=4 → 1**1.5 * 2 = 2.0, i.e. Swiss5+KO4), koSize=16 → 0.6**1.5 *
 *     4 ≈ 1.859, koSize=2 → 1**1.5 * 1 = 1.0.
 * Both match the canonical examples this module is tested against.
 */
function swissSplitScore(
  swissRounds: number,
  koRounds: number,
  targetSwissRounds: number,
): number {
  const coverage = Math.min(swissRounds / targetSwissRounds, 1);
  return coverage ** COVERAGE_EXPONENT * koRounds;
}

/**
 * All valid Swiss-qualifier splits for a field, either the single unbounded
 * heuristic split (no budget) or every valid budgeted split, best-first,
 * capped at MAX_SPLITS_PER_FAMILY.
 *
 * Budgeted splits always consume the *entire* budget by construction
 * (swissRounds := totalRoundsBudget - koRounds) — we never generate a split
 * that leaves rounds unused, so there's no separate "leftover" penalty to
 * apply here (contrast with `computeGroupSplits`, whose stage rounds are
 * fixed by group size and so *can* leave rounds unused).
 */
function computeSwissSplits(
  registrationCount: number,
  totalRoundsBudget: number | undefined,
): SwissSplit[] {
  if (totalRoundsBudget === undefined) {
    const koSize = koSizeFor(registrationCount);
    if (koSize >= registrationCount) return []; // never advance the whole field
    const swissRounds = qualifierSwissRounds(registrationCount);
    const koRounds = Math.log2(koSize);
    return [{ koSize, koRounds, swissRounds, totalRounds: swissRounds + koRounds }];
  }

  const targetSwissRounds = Math.max(1, Math.ceil(Math.log2(registrationCount)));

  const scored = BUDGETED_KO_SIZES.filter((koSize) => koSize < registrationCount)
    .map((koSize) => {
      const koRounds = Math.log2(koSize);
      const swissRounds = totalRoundsBudget - koRounds;
      return { koSize, koRounds, swissRounds };
    })
    .filter(({ swissRounds }) => swissRounds >= MIN_QUALIFIER_ROUNDS)
    .map((split) => ({
      ...split,
      score: swissSplitScore(split.swissRounds, split.koRounds, targetSwissRounds),
    }));

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SPLITS_PER_FAMILY)
    .map(({ koSize, koRounds, swissRounds }) => ({
      koSize,
      koRounds,
      swissRounds,
      totalRounds: swissRounds + koRounds,
    }));
}

function swissSplitRationaleParams(
  registrationCount: number,
  split: SwissSplit,
): Record<string, string | number> {
  return {
    participants: registrationCount,
    totalRounds: split.totalRounds,
    swissRounds: split.swissRounds,
    koSize: split.koSize,
    koRounds: split.koRounds,
  };
}

function swissToKoSuggestion(
  registrationCount: number,
  split: SwissSplit,
  teams: boolean | undefined,
  budgeted: boolean,
): PipelineSuggestion {
  return {
    preset: "SWISS_TO_KO",
    stages: [
      { system: "SWISS", rounds: split.swissRounds, advanceCount: split.koSize },
      { system: "KNOCKOUT", rounds: split.koRounds },
    ],
    totalRounds: split.totalRounds,
    rationaleKey: rationaleKeyFor("swissToKo", teams, budgeted),
    rationaleParams: swissSplitRationaleParams(registrationCount, split),
  };
}

function swissToPlacementSuggestion(
  registrationCount: number,
  split: SwissSplit,
  teams: boolean | undefined,
  budgeted: boolean,
): PipelineSuggestion {
  return {
    preset: "SWISS_TO_PLACEMENT",
    stages: [
      { system: "SWISS", rounds: split.swissRounds, advanceCount: split.koSize },
      { system: "PLACEMENT_BRACKET", rounds: split.koRounds },
    ],
    totalRounds: split.totalRounds,
    rationaleKey: rationaleKeyFor("swissToPlacement", teams, budgeted),
    rationaleParams: swissSplitRationaleParams(registrationCount, split),
  };
}

// ─── Groups-then-KO splits ───────────────────────────────

interface GroupSplit {
  groupCount: number;
  groupSize: number;
  koSize: number;
  rrRounds: number;
  koRounds: number;
  totalRounds: number;
}

/**
 * Groups-then-KO splits: only possible when registrationCount cleanly
 * splits into 2 or 4 groups of 4-8 players — anything else would need
 * uneven groups, which we never suggest silently (no bad-fit suggestion is
 * better than a lopsided one). Unlike the Swiss qualifier, group size (and
 * therefore round-robin rounds) is fixed by registrationCount / groupCount,
 * not freely chosen — so a budget can only ever *filter* these candidates,
 * never reshape them, and a valid split can leave the budget partially
 * unused.
 */
function computeGroupSplits(
  registrationCount: number,
  totalRoundsBudget: number | undefined,
): GroupSplit[] {
  const candidates: GroupSplit[] = [];
  for (const groupCount of [4, 2]) {
    if (registrationCount % groupCount !== 0) continue;
    const groupSize = registrationCount / groupCount;
    if (groupSize < 4 || groupSize > 8) continue;

    const koSize = groupCount * 2;
    if (koSize >= registrationCount) continue; // defensive; unreachable given groupSize >= 4
    const rrRounds = groupSize - 1;
    const koRounds = Math.log2(koSize);
    const totalRounds = rrRounds + koRounds;
    if (totalRoundsBudget !== undefined && totalRounds > totalRoundsBudget) continue;

    candidates.push({ groupCount, groupSize, koSize, rrRounds, koRounds, totalRounds });
  }

  if (totalRoundsBudget === undefined) {
    // Unbounded: keep the original "4 groups preferred over 2" behavior.
    return candidates.slice(0, 1);
  }

  // Budgeted: prefer the split that uses more of the budget (smaller
  // leftover — "use the budget fully or nearly"); among ties, prefer the
  // bigger bracket, same principle as the Swiss splits.
  return candidates
    .map((c) => ({ ...c, leftover: totalRoundsBudget - c.totalRounds }))
    .sort((a, b) => a.leftover - b.leftover || b.koSize - a.koSize)
    .slice(0, MAX_SPLITS_PER_FAMILY)
    .map(({ leftover: _leftover, ...c }) => c);
}

function groupsToKoSuggestion(
  registrationCount: number,
  split: GroupSplit,
  teams: boolean | undefined,
  budgeted: boolean,
): PipelineSuggestion {
  return {
    preset: "GROUPS_TO_KO",
    stages: [
      {
        system: "ROUND_ROBIN",
        rounds: split.rrRounds,
        groupCount: split.groupCount,
        advancePerGroup: 2,
        advanceCount: split.koSize,
      },
      { system: "KNOCKOUT", rounds: split.koRounds },
    ],
    totalRounds: split.totalRounds,
    rationaleKey: rationaleKeyFor("groupsToKo", teams, budgeted),
    rationaleParams: {
      participants: registrationCount,
      totalRounds: split.totalRounds,
      groupCount: split.groupCount,
      groupSize: split.groupSize,
      rrRounds: split.rrRounds,
      koSize: split.koSize,
      koRounds: split.koRounds,
    },
  };
}

// ─── Public API ──────────────────────────────────────────

/**
 * Suggest multi-stage pipelines for an expected registration count.
 *
 * Returns a ranked list, grouped by preset family in this order: SWISS_TO_KO,
 * then GROUPS_TO_KO, then SWISS_TO_PLACEMENT (within each family, budgeted
 * splits are ranked best-first by `swissSplitScore` / the groups leftover
 * rule; unbounded mode has exactly one split per family).
 * - SWISS_TO_KO leads because it's the general-purpose default — a Swiss
 *   qualifier followed by a clean knockout final works for any field size
 *   and is the most familiar pipeline shape for club events.
 * - GROUPS_TO_KO comes next: it's a *more specific* recommendation (only
 *   offered when the field splits evenly), a structural alternative for
 *   organizers who prefer round-robin groups over a Swiss qualifier.
 * - SWISS_TO_PLACEMENT is last: it shares the SWISS_TO_KO qualifier but
 *   replaces the terminal stage with a full placement bracket (every
 *   qualifier ranks, not just a top-cut winner), which is a more involved
 *   stage to run and explain — a secondary variant rather than the default.
 *
 * Below the minimum viable field (registrationCount < 4, or no split leaves
 * the KO/placement bracket smaller than the field itself) returns [].
 * No suggestion ever advances the whole field (advanceCount / groupCount *
 * advancePerGroup is always < registrationCount).
 */
export function suggestPipeline(
  registrationCount: number,
  opts: SuggestPipelineOptions = {},
): PipelineSuggestion[] {
  if (!Number.isFinite(registrationCount) || registrationCount < 4) return [];

  const { teams } = opts;
  // An invalid budget (non-finite, zero, negative) is treated the same as no
  // budget at all — we fall back to the unbounded heuristic rather than
  // returning nonsense or an empty list for a simple bad-input case.
  const totalRoundsBudget =
    opts.totalRounds !== undefined &&
    Number.isFinite(opts.totalRounds) &&
    opts.totalRounds >= 1
      ? opts.totalRounds
      : undefined;
  const budgeted = totalRoundsBudget !== undefined;

  const swissSplits = computeSwissSplits(registrationCount, totalRoundsBudget);
  const groupSplits = computeGroupSplits(registrationCount, totalRoundsBudget);

  return [
    ...swissSplits.map((s) => swissToKoSuggestion(registrationCount, s, teams, budgeted)),
    ...groupSplits.map((s) => groupsToKoSuggestion(registrationCount, s, teams, budgeted)),
    ...swissSplits.map((s) =>
      swissToPlacementSuggestion(registrationCount, s, teams, budgeted),
    ),
  ];
}
