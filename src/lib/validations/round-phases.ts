import { z } from "zod";
import { MATCH_FORMATS, MAX_WEIGHT } from "@/lib/match-format/sections";
import { MAX_PHASE_ROUNDS, MAX_ROUND_PHASES, phasesTotal } from "@/lib/round-phases/phases";

/** The rounds of a stage in sections (src/lib/round-phases/phases.ts). */
export const roundPhasesSchema = z.object({
  sections: z
    .array(
      z.object({
        format: z.enum(MATCH_FORMATS),
        timeControl: z.string().trim().min(1).max(32),
        rounds: z.number().int().min(1).max(MAX_PHASE_ROUNDS),
        weight: z.number().positive().max(MAX_WEIGHT).multipleOf(0.001),
      }),
    )
    .min(1)
    .max(MAX_ROUND_PHASES)
    .refine((s) => phasesTotal(s) <= MAX_PHASE_ROUNDS, { message: `The sections have at most ${MAX_PHASE_ROUNDS} rounds` }),
  restart: z.boolean(),
});
