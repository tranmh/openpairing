import type { StageGroup } from "@/generated/prisma/client";
import { orderedFieldEntrantIds } from "./roster";
import type { StageNameTranslator } from "./stage-names";
import { StageError, type StageExecutor } from "./types";

/**
 * StageGroup materialization for grouped round-robin stages
 * (docs/plans/multi-stage-pipeline.md §Schema "StageGroup: only for grouped RR",
 * Phase 5 "StageGroup wiring").
 *
 * Two layers:
 *
 *  - **pure**: `groupLetters` / `groupLabelForIndex` (the localized group
 *    labels) and
 *    `snakeGroupIndex` / `snakeGroupAssignment` (which seed lands in which
 *    group);
 *  - **DB**: `rebuildStageGroups` / `replaceStageSlots` / `assignSlotsToGroups`,
 *    driven by the stage CRUD routes (SETUP preview) and by the rounds route
 *    (authoritative rebuild at the moment the first round is generated, when the
 *    field is final).
 *
 * `StageSlot.seed` is stage-wide (1..N over the whole stage, see the schema
 * comment), so a group's internal order is always "its slots sorted by seed" and
 * the group assignment is a pure function of the seed order plus the group count.
 */

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The letters of the group at `index`: "A", "B", … "Z", then "AA", "AB", ….
 *
 * Past Z the letters continue with two ("AA") rather than wrapping to "A"
 * again: two groups sharing a label would make the standings and the
 * transition dialog ambiguous.
 */
export function groupLetters(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error(`groupLetters: index must be a non-negative integer, got ${index}`);
  }
  let n = index;
  let letters = "";
  do {
    letters = LETTERS[n % 26] + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

/**
 * The persisted label of a NEW group: `stages.defaultGroupName` with its
 * letters — de "Gruppe A" (exactly the label that used to be hardcoded),
 * en "Group A". See src/lib/stages/stage-names.ts for who passes which
 * translator.
 */
export function groupLabelForIndex(index: number, t: StageNameTranslator): string {
  return t("defaultGroupName", { letters: groupLetters(index) });
}

/** Label for a group the caller is about to create, by group index. */
export type GroupLabeler = (index: number) => string;

/**
 * Snake (serpentine) group for a 0-based seed position.
 *
 * Tier `t` = `floor(position / groupCount)` holds one entrant per group; even
 * tiers are filled A→Z, odd tiers Z→A. So with 4 groups the seed order
 * 1..8 becomes A B C D | D C B A.
 *
 * **Why snake and not plain round-robin (`position % groupCount`)**: modulo hands
 * group A the best entrant of every tier (seeds 1, G+1, 2G+1, …), i.e. a
 * systematically stronger group — the pairing engine can't fix that and the
 * qualifier cut would be measurably harder in group A. The serpentine walk
 * equalizes the seed sums (exactly, when the field divides evenly) and is the
 * standard way to build balanced groups. It is applied to the **initial seed
 * order** of the stage (`StageSlot.seed`, i.e. starting rank / rating order),
 * never to a mid-stage standing.
 */
export function snakeGroupIndex(position: number, groupCount: number): number {
  if (!Number.isInteger(groupCount) || groupCount < 1) {
    throw new Error(`snakeGroupIndex: groupCount must be >= 1, got ${groupCount}`);
  }
  if (!Number.isInteger(position) || position < 0) {
    throw new Error(`snakeGroupIndex: position must be a non-negative integer, got ${position}`);
  }
  const tier = Math.floor(position / groupCount);
  const column = position % groupCount;
  return tier % 2 === 0 ? column : groupCount - 1 - column;
}

/** `snakeGroupIndex` for every slot of a stage, in seed order. */
export function snakeGroupAssignment(slotCount: number, groupCount: number): number[] {
  return Array.from({ length: slotCount }, (_, i) => snakeGroupIndex(i, groupCount));
}

/**
 * Authored group count of a stage, read defensively off the raw `Stage.config`
 * JSON (which is `{}` on Phase-1 backfilled rows — see the module doc of
 * src/lib/validations/stage.ts). Anything that is not an integer >= 2 means
 * "ungrouped" and reads as 0, so a malformed config can never produce a single
 * bogus group.
 */
export function groupCountFromConfig(config: unknown): number {
  if (!config || typeof config !== "object" || Array.isArray(config)) return 0;
  const value = (config as Record<string, unknown>).groupCount;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 2) return 0;
  return value;
}

// ─── DB helpers ────────────────────────────────────────────────────────────

/**
 * Make the stage's `StageGroup` rows match `groupCount`, preserving the ids of
 * the groups that survive (slots reference them, and a `StageGroup` delete
 * nulls the referencing slots' `groupId` via `onDelete: SetNull`).
 *
 * `groupCount <= 1` is "ungrouped": every group row is removed, because the
 * schema's contract is that an ungrouped stage has NO `StageGroup` rows at all —
 * a single group would make `validatePipeline`'s `topKPerGroupRequiresGroups`
 * check and the rounds route's "is this stage grouped" test disagree.
 *
 * Only NEW groups are labelled (`groupLabel`); a surviving group keeps its
 * label. Labels are persisted data in the locale of whoever created them, so
 * "repairing" them to the current caller's label would rename a German
 * pipeline the moment an English arbiter edits it (and back again). Nothing
 * derives meaning from a label — groups are identified by index and id.
 */
export async function rebuildStageGroups(
  tx: StageExecutor,
  stageId: string,
  groupCount: number,
  groupLabel: GroupLabeler,
): Promise<StageGroup[]> {
  if (!Number.isInteger(groupCount) || groupCount <= 1) {
    await tx.stageGroup.deleteMany({ where: { stageId } });
    return [];
  }

  const existing = await tx.stageGroup.findMany({
    where: { stageId },
    orderBy: { index: "asc" },
  });

  const surplus = existing.filter((g) => g.index >= groupCount);
  if (surplus.length > 0) {
    await tx.stageGroup.deleteMany({ where: { stageId, index: { gte: groupCount } } });
  }

  const byIndex = new Map(existing.map((g) => [g.index, g]));
  const groups: StageGroup[] = [];
  for (let index = 0; index < groupCount; index++) {
    const current = byIndex.get(index);
    if (!current) {
      groups.push(
        await tx.stageGroup.create({ data: { stageId, index, label: groupLabel(index) } }),
      );
      continue;
    }
    groups.push(current);
  }
  return groups;
}

/**
 * Replace a stage's roster with `entrantIds`, seeded 1..N **in the given order**
 * (the caller owns the seed order: starting rank, rating or the tournament's
 * `rrSortOrder`).
 *
 * Refuses to run when any slot carries `entryRank`, i.e. when the roster was
 * materialized by a stage transition: that roster is the frozen result of a cut
 * and only `reopen` may change it.
 */
export async function replaceStageSlots(
  tx: StageExecutor,
  stageId: string,
  entrantIds: string[],
  teamSystem: boolean,
): Promise<number> {
  if (new Set(entrantIds).size !== entrantIds.length) {
    throw new StageError(
      "INVALID_OVERRIDES",
      `Refusing to seed stage ${stageId}: the entrant list contains duplicates`,
      { stageId },
    );
  }

  const cutSeeded = await tx.stageSlot.count({
    where: { stageId, entryRank: { not: null } },
  });
  if (cutSeeded > 0) {
    throw new StageError(
      "INVALID_OVERRIDES",
      `Refusing to re-seed stage ${stageId}: its roster came from a stage transition (${cutSeeded} slots carry entryRank). Reopen the previous stage instead.`,
      { stageId },
    );
  }

  await tx.stageSlot.deleteMany({ where: { stageId } });
  if (entrantIds.length === 0) return 0;

  await tx.stageSlot.createMany({
    data: entrantIds.map((id, i) => ({
      stageId,
      seed: i + 1,
      ...(teamSystem ? { teamId: id } : { playerId: id }),
    })),
  });
  return entrantIds.length;
}

/**
 * Snake-assign the stage's slots (seed ASC) to `groups` (index ASC). Returns how
 * many slots actually changed group, so a repeated call is a cheap no-op.
 *
 * An empty `groups` list clears every `groupId` — the inverse operation, used
 * when a stage stops being grouped.
 */
export async function assignSlotsToGroups(
  tx: StageExecutor,
  stageId: string,
  groups: StageGroup[],
): Promise<number> {
  const slots = await tx.stageSlot.findMany({
    where: { stageId },
    orderBy: { seed: "asc" },
    select: { id: true, groupId: true },
  });

  if (groups.length === 0) {
    let cleared = 0;
    for (const slot of slots) {
      if (slot.groupId === null) continue;
      await tx.stageSlot.update({ where: { id: slot.id }, data: { groupId: null } });
      cleared++;
    }
    return cleared;
  }

  const ordered = [...groups].sort((a, b) => a.index - b.index);
  const assignment = snakeGroupAssignment(slots.length, ordered.length);
  let changed = 0;
  for (let i = 0; i < slots.length; i++) {
    const target = ordered[assignment[i]].id;
    if (slots[i].groupId === target) continue;
    await tx.stageSlot.update({ where: { id: slots[i].id }, data: { groupId: target } });
    changed++;
  }
  return changed;
}

export interface SyncStageGroupsArgs {
  tournamentId: string;
  stageId: string;
  /** Authored group count (`Stage.config.groupCount`); <= 1 means ungrouped. */
  groupCount: number;
  teamSystem: boolean;
  /**
   * Re-seed the stage's roster from the tournament's own field before assigning
   * groups. Only ever true for the pipeline's FIRST stage: every later stage gets
   * its roster from the transition that feeds it, and filling it with the whole
   * field would put eliminated entrants into a bracket.
   */
  seedRosterFromField: boolean;
  /**
   * Label of a group that has to be created, by index — usually
   * `(i) => groupLabelForIndex(i, t)` with the request's stage-name translator;
   * the copy route passes the source tournament's labels.
   */
  groupLabel: GroupLabeler;
}

export interface SyncStageGroupsResult {
  groups: StageGroup[];
  slotsCreated: number;
  slotsAssigned: number;
}

/**
 * Bring a stage's groups — and, for the pipeline's first stage, its roster — in
 * line with the authored `groupCount`. Called by the stage CRUD routes (SETUP
 * only, so re-seeding the roster is safe) and by the rounds route, which rebuilds
 * the roster once more at generation time because players may have been added
 * after the pipeline was authored.
 *
 * Run inside the caller's transaction: groups, roster and assignment must commit
 * together or a stage is left half-grouped.
 */
export async function syncStageGroups(
  tx: StageExecutor,
  args: SyncStageGroupsArgs,
): Promise<SyncStageGroupsResult> {
  const groups = await rebuildStageGroups(tx, args.stageId, args.groupCount, args.groupLabel);

  let slotsCreated = 0;
  if (groups.length > 0 && args.seedRosterFromField) {
    const entrantIds = await orderedFieldEntrantIds(
      tx,
      args.tournamentId,
      args.teamSystem,
      // A withdrawn player must not occupy a slot in a round-robin group: the
      // group's schedule is fixed up front and every seat has to be played.
      { activeOnly: true },
    );
    slotsCreated = await replaceStageSlots(tx, args.stageId, entrantIds, args.teamSystem);
  }

  const slotsAssigned = await assignSlotsToGroups(tx, args.stageId, groups);
  return { groups, slotsCreated, slotsAssigned };
}
