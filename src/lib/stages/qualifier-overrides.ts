import type { SeedAssignment } from "./transition";
import { slotEntrantId } from "./slot-entrant";

/**
 * Re-validation of the arbiter's overrides in a stage close body
 * (`confirmedQualifierIds`, `manualSeedOverrides`): pure, no database. Used by
 * the close planner (close-plan.ts); kept apart from transition-target.ts,
 * whose guard loader reads the database, so the planner stays db-free.
 */

/**
 * Re-validate an arbiter's manual qualifier list against the stage's own
 * ranking. Nothing from the request body is trusted: the ids must be exactly
 * `k` distinct entrants of THIS stage. Returns the ids in ranking order (so the
 * resulting seeding is still rank-ordered unless `manualSeedOverrides` says
 * otherwise), or null when the list is invalid.
 */
export function resolveConfirmedQualifiers(
  confirmedIds: string[],
  rankedEntrantIds: string[],
  k: number,
): string[] | null {
  const unique = new Set(confirmedIds);
  if (unique.size !== confirmedIds.length) return null;
  if (confirmedIds.length !== k) return null;
  const roster = new Set(rankedEntrantIds);
  if (confirmedIds.some((id) => !roster.has(id))) return null;
  return rankedEntrantIds.filter((id) => unique.has(id));
}

/** One group whose share of an override list is the wrong size. */
export interface OverrideGroupQuota {
  groupIndex: number | null;
  groupLabel: string | null;
  /** How many of the arbiter's ids fell in this group. */
  selected: number;
  /** How many the rule demands from it. */
  expected: number;
}

/**
 * Per-group quota check for a `TOP_K_PER_GROUP` override (M6).
 *
 * `resolveConfirmedQualifiers` only counts: it accepts any k distinct entrants of
 * the stage. Under a per-group cut that is not enough — "top 2 of each of the
 * four groups" is satisfied by 8 ids, and 8 ids ALL FROM GROUP A pass. That
 * builds a bracket in which three groups are unrepresented, silently, with an
 * `arbiterResolvedTie` audit entry that reads as if a tie had been broken.
 *
 * Returns the offending groups (empty = valid), each named, so the 400 can tell
 * the arbiter which group to fix rather than "invalid overrides". Groups that
 * exist in the ranking but got nothing are reported too — with `selected: 0` —
 * because that is precisely the failure mode above.
 */
export function validateOverrideGroupQuotas(args: {
  confirmedIds: readonly string[];
  ranking: readonly {
    entrantId: string;
    groupIndex?: number | null;
    groupLabel?: string | null;
    /**
     * A WAM entrant in no group of the cut (`StageRankingEntry.outsideGroups`):
     * it belongs to no group's quota, so picking it never fills one.
     */
    outsideGroups?: boolean;
  }[];
  /** `rule.k` — the per-GROUP cut size, not the total. */
  kPerGroup: number;
  /**
   * What each group must contribute when that is not `kPerGroup`, keyed by
   * `groupIndex` (0 for an ungrouped row): the computed cut's own share per
   * group under `tieAtCut: "ALL_ADVANCE"`, which widens a tied group past k.
   */
  expectedByGroup?: ReadonlyMap<number, number>;
}): OverrideGroupQuota[] {
  const confirmed = new Set(args.confirmedIds);

  // Group order is `groupIndex`, which is the only deterministic one there is
  // (see StageRankingEntry.groupIndex); an ungrouped row lands in group 0.
  const counts = new Map<number, OverrideGroupQuota>();
  for (const row of args.ranking) {
    if (row.outsideGroups === true) continue;
    const groupIndex = row.groupIndex ?? 0;
    let quota = counts.get(groupIndex);
    if (!quota) {
      quota = {
        groupIndex: row.groupIndex ?? null,
        groupLabel: row.groupLabel ?? null,
        selected: 0,
        // With the computed cut's shape, a group it takes nobody from expects 0.
        expected: args.expectedByGroup ? (args.expectedByGroup.get(groupIndex) ?? 0) : args.kPerGroup,
      };
      counts.set(groupIndex, quota);
    }
    if (confirmed.has(row.entrantId)) quota.selected += 1;
  }

  return [...counts.values()]
    .filter((quota) => quota.selected !== quota.expected)
    .sort((a, b) => (a.groupIndex ?? 0) - (b.groupIndex ?? 0));
}

/**
 * Apply `manualSeedOverrides` to a computed seeding. The overrides must be a
 * complete permutation of 1..k over exactly the qualifier set — a partial list
 * would leave two entrants sharing a seed (and `@@unique([stageId, seed])`
 * would fail deep inside the transaction instead of as a clean 400).
 *
 * `entryRank` is preserved: seeding is the arbiter's call, provenance is a fact.
 */
export function applySeedOverrides(
  seeding: SeedAssignment[],
  overrides: { entrantId: string; seed: number }[],
): SeedAssignment[] | null {
  if (overrides.length !== seeding.length) return null;

  const byEntrant = new Map(
    seeding.map((slot) => [slotEntrantId(slot) ?? "", slot]),
  );
  const seenSeeds = new Set<number>();
  const seenEntrants = new Set<string>();
  const result: SeedAssignment[] = [];

  for (const override of overrides) {
    const slot = byEntrant.get(override.entrantId);
    if (!slot) return null;
    if (seenEntrants.has(override.entrantId)) return null;
    if (!Number.isInteger(override.seed) || override.seed < 1 || override.seed > seeding.length) return null;
    if (seenSeeds.has(override.seed)) return null;
    seenEntrants.add(override.entrantId);
    seenSeeds.add(override.seed);
    result.push({ ...slot, seed: override.seed });
  }

  return result.sort((a, b) => a.seed - b.seed);
}
