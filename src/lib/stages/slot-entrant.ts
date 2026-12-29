/**
 * Slot (or ranking entry, seed assignment) → entrant id: the ONE definition
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5). A `StageSlot`, a
 * `StageRankingEntry` and a `SeedAssignment` each carry a `playerId` and a
 * `teamId`, one of which names the entrant.
 *
 * - With `kind`, kind-directed: the team id of a team stage, the player id of
 *   an individual one — an id of the other kind is ignored.
 * - Without `kind`, coalescing: the player id, else the team id.
 *
 * Either way a missing id is `null`; callers keep their own reading of it
 * (`?? ""`, dropped by `filter`, kept as `null`). No constraint forbids a slot
 * with both ids or with neither, and the two readings differ on exactly those
 * (pinned in `__tests__/slot-entrant-id-characterization.test.ts`).
 *
 * `slotEntrantRef` is the third reading, of the writers: the entrant columns a
 * slot row is written with — team first, by truthiness.
 *
 * Pure and Prisma-free, so client components may import it. Hand-written
 * copies are flagged by the `stage-scope/no-hand-written-slot-entrant` ESLint
 * rule (`./slot-entrant-lint.mjs`).
 */

/** The entrant kind of a stage (`entrantKind` in `@/lib/tournament-types`). */
export type SlotEntrantKind = "individual" | "team";

/** Anything that names its entrant by a player id or a team id. */
export interface SlotEntrantIds {
  playerId?: string | null;
  teamId?: string | null;
}

export function slotEntrantId(slot: SlotEntrantIds, kind?: SlotEntrantKind): string | null {
  if (kind === undefined) return slot.playerId ?? slot.teamId ?? null;
  return (kind === "team" ? slot.teamId : slot.playerId) ?? null;
}

/** The entrant ids of the slots, in their order, missing ids dropped (kind-directed). */
export function slotEntrantIds(slots: readonly SlotEntrantIds[], kind: SlotEntrantKind): string[] {
  return slots
    .map((slot) => slotEntrantId(slot, kind))
    .filter((id): id is string => Boolean(id));
}

/** The entrant columns of a slot row: its team id, or else its player id. */
export type SlotEntrantRef = { teamId: string } | { playerId: string | null | undefined };

/**
 * The entrant columns a `StageSlot` row is written with from a seed (or slot):
 * `{ teamId }` when the team id is truthy, else `{ playerId }` (also when the
 * player id is missing: `{ playerId: undefined }`). Team first, by truthiness —
 * what the transition and playoff writers always wrote; on a seed with both ids
 * it names the team, where the coalescing `slotEntrantId(slot)` names the
 * player (pinned in `__tests__/transition.test.ts`, "the entrant of each
 * written slot").
 */
export function slotEntrantRef(slot: SlotEntrantIds): SlotEntrantRef {
  return slot.teamId ? { teamId: slot.teamId } : { playerId: slot.playerId };
}
