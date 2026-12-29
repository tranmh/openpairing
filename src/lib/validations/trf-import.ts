import { z } from "zod";

export const trfImportSchema = z.object({
  ratedFide: z.boolean().default(false),
  ratedNational: z.boolean().default(false),
  fallbackName: z.string().optional(),
  typeOverride: z.enum(["SWISS", "ROUND_ROBIN"]).optional(),
});

export type TrfImportOptions = z.infer<typeof trfImportSchema>;

export const TRF_MAX_FILE_BYTES = 1_048_576; // 1 MB
