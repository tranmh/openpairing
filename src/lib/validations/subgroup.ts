import { z } from "zod";

/**
 * Swiss subgroups (docs/plans/swiss-subgroup-pairing-preference.md):
 * arbiter-defined groups within an individual Swiss tournament. Players
 * carry 0 or 1 subgroup; point-tied players prefer same-subgroup opponents
 * via a soft post-engine pass (bbpPairings only).
 */

/** Create / rename payload. Name is unique per tournament (DB-enforced). */
export const subgroupNameSchema = z.object({
  name: z.string().trim().min(1).max(50),
});

export type SubgroupNameValues = z.infer<typeof subgroupNameSchema>;

/**
 * Replace a subgroup's member set: every listed player is assigned to the
 * subgroup, current members not listed are unassigned. In-tournament data
 * is bounded at ≤500 players by design.
 */
export const subgroupMembersSchema = z.object({
  playerIds: z.array(z.string().min(1)).max(500),
});

export type SubgroupMembersValues = z.infer<typeof subgroupMembersSchema>;
