import { z } from "zod";
import { WAM_GROUP_SIZE } from "@/lib/wam/group-size-solver";

/** Group-assignment methods understood by `assignPlayersToGroups`. */
export const WAM_GROUP_METHODS = ["SEQUENTIAL", "SERPENTINE", "RANDOM"] as const;
export type WamGroupMethod = (typeof WAM_GROUP_METHODS)[number];

/** The most the director can add to or take off a rating for the draw. */
export const WAM_MAX_BOOST = 1000;

/**
 * Body for `POST /api/tournaments/[id]/wam-groups` (MCP `create_wam_groups`;
 * WAM tournaments in SETUP only): how active players are dealt into groups,
 * or, with `groups`, the groups as the director arranged them.
 */
export const wamGroupsCreateSchema = z.object({
  method: z.enum(WAM_GROUP_METHODS),
  groupSize: z.number().int().min(WAM_GROUP_SIZE.min).max(WAM_GROUP_SIZE.max).optional().describe("Players per group; stored as the tournament's group size"),
  boosts: z.record(z.string(), z.number().int().min(-WAM_MAX_BOOST).max(WAM_MAX_BOOST)).optional().describe("Player id -> points added to the rating for this draw only; players left out keep theirs"),
  groups: z
    .array(z.object({ groupName: z.string().trim().min(1).max(40), playerIds: z.array(z.string()).min(1).max(100) }))
    .min(1)
    .max(200)
    .optional()
    .describe("The finished groups (every active player once) instead of a draw"),
});
export type WamGroupsCreate = z.infer<typeof wamGroupsCreateSchema>;
