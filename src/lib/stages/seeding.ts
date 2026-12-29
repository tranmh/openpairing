import { standardBracketSeeding } from "@/lib/knockout/bracket";
import type { TransitionRule } from "@/lib/validations/stage";
import { StageError } from "./types";

/**
 * Seeding mappings — "in which order do a stage's qualifiers enter the next
 * stage" (docs/plans/multi-stage-pipeline.md §Schema, `transitionRule.seeding`).
 *
 * Everything here is pure. The output is a SEED ORDER: element *i* of the
 * returned array becomes `StageSlot.seed = i + 1`, and both bracket generators
 * (`generateBracketFromPlayerIds`, `generateTeamBracket`) treat their input's
 * array order as seed order — so the seed order alone determines the first-round
 * matches (1v8, 4v5, 2v7, 3v6 for eight seeds).
 */

export interface SeedableQualifier {
  entrantId: string;
  /** Rank in the stage being closed — rank *within the group* for grouped stages. */
  rank: number;
  /** `StageGroup.index`, or null/undefined for an ungrouped stage. */
  groupIndex?: number | null;
}

/** True when at least one qualifier carries a group. */
function isGrouped(qualified: SeedableQualifier[]): boolean {
  return qualified.some((q) => q.groupIndex !== null && q.groupIndex !== undefined);
}

/**
 * Tier-major, group-minor order: every group's best qualifier first (in group
 * order), then every group's second qualifier, and so on — A1, B1, C1, …, A2,
 * B2, C2, …
 *
 * The tier is a qualifier's **position among its own group's qualifiers**, not
 * its raw `rank`. The two differ whenever a withdrawal promotes somebody (group
 * A's second qualifier may be its rank 3) or two entrants share a rank inside the
 * cut; keying on the raw rank would then push a promoted qualifier into a later
 * tier than the group-mate it actually replaced and break the interleave. Input
 * order inside a group is preserved, and `computeQualifiers` hands the qualifiers
 * over in ranking order, so "position" is "rank order within the group".
 *
 * This is the order both `PRESERVE_RANK` and `CROSS_GROUP_SNAKE` produce for a
 * grouped stage, and it is not a coincidence — it is the only ordering of the
 * (rank × group) matrix that a standard bracket turns into an all-cross-group
 * first round:
 *
 * With G groups, k qualifiers each and N = G·k bracket slots, this order puts the
 * entrant at seed *s* in group `(s-1) mod G`. The standard bracket pairs seed *s*
 * with seed *N+1-s*, whose group is `(-s) mod G`, so a same-group first-round
 * match would need `2s ≡ 1 (mod G)`. N is a power of two and G > 1 divides it, so
 * G is even and the congruence has no solution: **no first-round match is ever
 * between two entrants of the same group.**
 *
 * The intuitive "serpentine" alternative (reverse every other rank tier, i.e.
 * A1,B1 then B2,A2) breaks exactly that property — for two groups it pairs seed 1
 * (A1) with seed 4 (A2), a same-group opener — which is why the snake belongs in
 * the *group assignment* (see `snakeGroupAssignment` in groups.ts) and not in the
 * bracket seeding.
 *
 * Groups themselves are visited in `groupIndex` order — never by group id, which
 * is a cuid and sorts arbitrarily.
 */
function tierMajorOrder<T extends SeedableQualifier>(qualified: T[]): T[] {
  const buckets = new Map<number, T[]>();
  for (const entry of qualified) {
    const groupIndex = entry.groupIndex ?? 0;
    const bucket = buckets.get(groupIndex);
    if (bucket) bucket.push(entry);
    else buckets.set(groupIndex, [entry]);
  }

  const ordered = [...buckets.entries()].sort(([a], [b]) => a - b).map(([, b]) => b);
  const depth = Math.max(...ordered.map((bucket) => bucket.length));

  const out: T[] = [];
  for (let tier = 0; tier < depth; tier++) {
    for (const bucket of ordered) {
      if (tier < bucket.length) out.push(bucket[tier]);
    }
  }
  return out;
}

/**
 * Default seed order for a rule's `seeding`, ignoring `SEEDING_MAP` (which is
 * expressed relative to this order).
 *
 * - ungrouped stage → the qualifier list as given, which is ranking order
 *   ("preserve rank" literally);
 * - grouped stage → `tierMajorOrder`, because the per-group tables have no
 *   common ranking to preserve; interleaving them by rank is what "preserve
 *   rank" can mean across groups.
 */
function defaultOrder<T extends SeedableQualifier>(qualified: T[]): T[] {
  return isGrouped(qualified) ? tierMajorOrder(qualified) : [...qualified];
}

/**
 * Apply an explicit `seedingMap`.
 *
 * The map is a list of `[sourceRank, targetSeed]` pairs. `sourceRank` is the
 * qualifier's **1-based position in the default seed order** — for an ungrouped
 * stage that is its rank in the closing stage; for a grouped stage the ranks
 * repeat once per group, so the position in the interleaved order (A1=1, B1=2,
 * A2=3, …) is the only unambiguous key a `[number, number]` tuple can carry.
 *
 * Coverage is total or nothing: the sources must be exactly 1..k and the targets
 * exactly a permutation of 1..k. A partial map would leave qualifiers unseeded
 * (and `@@unique([stageId, seed])` would then fail deep inside the close
 * transaction instead of as a clean, explainable error).
 */
function applySeedingMap(
  ordered: SeedableQualifier[],
  seedingMap: [number, number][] | undefined,
): SeedableQualifier[] {
  const k = ordered.length;
  if (!seedingMap || seedingMap.length === 0) {
    throw new StageError(
      "SEEDING_MAP_INVALID",
      "seeding is SEEDING_MAP but the transition rule carries no seedingMap",
      { details: { expectedCount: k, mappedCount: 0 } },
    );
  }

  if (seedingMap.length !== k) {
    throw new StageError(
      "SEEDING_MAP_INVALID",
      `seedingMap describes ${seedingMap.length} of ${k} qualifiers — it must cover exactly the qualifier set`,
      { details: { expectedCount: k, mappedCount: seedingMap.length } },
    );
  }

  const seenSources = new Set<number>();
  const seenTargets = new Set<number>();
  const result: Array<SeedableQualifier | undefined> = new Array(k);

  for (const [source, target] of seedingMap) {
    if (source < 1 || source > k || seenSources.has(source)) {
      throw new StageError(
        "SEEDING_MAP_INVALID",
        `seedingMap source rank ${source} is out of range 1..${k} or duplicated`,
        { details: { expectedCount: k, mappedCount: seedingMap.length, source } },
      );
    }
    if (target < 1 || target > k || seenTargets.has(target)) {
      throw new StageError(
        "SEEDING_MAP_INVALID",
        `seedingMap target seed ${target} is out of range 1..${k} or duplicated`,
        { details: { expectedCount: k, mappedCount: seedingMap.length, target } },
      );
    }
    seenSources.add(source);
    seenTargets.add(target);
    result[target - 1] = ordered[source - 1];
  }

  // Unreachable given the two permutation checks above; kept so a future edit
  // cannot introduce a hole silently.
  if (result.some((q) => q === undefined)) {
    throw new StageError("SEEDING_MAP_INVALID", "seedingMap left a seed unfilled", {
      details: { expectedCount: k, mappedCount: seedingMap.length },
    });
  }

  return result as SeedableQualifier[];
}

/**
 * Order a stage's qualifiers for entry into the next stage.
 *
 * @throws StageError GROUPS_REQUIRED when `CROSS_GROUP_SNAKE` is applied to an
 *   ungrouped ranking.
 * @throws StageError SEEDING_MAP_INVALID when `SEEDING_MAP`'s map does not
 *   cover exactly the qualifier set.
 */
export function orderQualifiersForSeeding<T extends SeedableQualifier>(
  qualified: T[],
  rule: TransitionRule,
): T[] {
  if (rule.seeding === "CROSS_GROUP_SNAKE" && !isGrouped(qualified)) {
    throw new StageError(
      "GROUPS_REQUIRED",
      "seeding CROSS_GROUP_SNAKE needs a grouped predecessor stage — the qualifiers carry no group",
      { details: { seeding: rule.seeding } },
    );
  }

  const ordered = defaultOrder(qualified);

  if (rule.seeding === "SEEDING_MAP") {
    return applySeedingMap(ordered, rule.seedingMap as [number, number][] | undefined) as T[];
  }

  // PRESERVE_RANK, CROSS_GROUP_SNAKE and MANUAL all use the default order.
  // MANUAL means "the arbiter reseeds by hand": the per-entrant overrides are
  // applied at close time (`manualSeedOverrides`, validated as a full permutation
  // in qualifier-overrides.ts), so the mapping itself just needs a sane starting
  // point rather than a NOT_IMPLEMENTED refusal.
  return ordered;
}

/**
 * First-round seed pairs (1-based) of a standard single-elimination bracket of
 * `size` seeds — a thin, test-facing wrapper over the knockout library's
 * `standardBracketSeeding` so the seeding rules can be asserted against the very
 * bracket the KO stage will build.
 */
export function bracketFirstRoundSeedPairs(size: number): [number, number][] {
  if (size < 2 || (size & (size - 1)) !== 0) {
    throw new Error(
      `bracketFirstRoundSeedPairs: size must be a power of two >= 2, got ${size}`,
    );
  }
  return standardBracketSeeding(size).map(([a, b]) => [a + 1, (b as number) + 1]);
}
