import { z } from "zod";

/** Group-assignment methods understood by `assignPlayersToGroups`. */
export const WAM_GROUP_METHODS = ["SEQUENTIAL", "SERPENTINE", "RANDOM"] as const;
export type WamGroupMethod = (typeof WAM_GROUP_METHODS)[number];

/**
 * Body for `POST /api/tournaments/[id]/wam-groups` (MCP `create_wam_groups`;
 * WAM tournaments in SETUP only): how active players are dealt into groups.
 */
export const wamGroupsCreateSchema = z.object({
  method: z.enum(WAM_GROUP_METHODS),
});
export type WamGroupsCreate = z.infer<typeof wamGroupsCreateSchema>;
