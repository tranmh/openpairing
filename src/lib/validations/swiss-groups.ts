import { z } from "zod";
import { SWISS_GROUP_MODES } from "@/lib/swiss-groups/assign";

/** The groups of a Swiss: 1 = one field. `members`: by hand, player id → index of the group. */
export const swissGroupsSchema = z
  .object({
    count: z.number().int().min(1).max(26),
    mode: z.enum(SWISS_GROUP_MODES),
    members: z.record(z.string(), z.number().int().min(0).max(25)).optional(),
  })
  .strict()
  .refine((v) => Object.values(v.members ?? {}).every((g) => g < v.count), { path: ["members"] });
