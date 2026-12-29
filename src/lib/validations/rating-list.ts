import { z } from "zod";

export const fideImportSchema = z.object({
  type: z.enum(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]),
});

export type FideImportValues = z.infer<typeof fideImportSchema>;

export const columnMappingSchema = z.record(
  z.string(),
  z.enum([
    "name", "rating", "nationalId", "fideId", "title",
    "federation", "club", "birthDate", "sex", "kFactor", "skip",
  ])
);

export type ColumnMapping = z.infer<typeof columnMappingSchema>;

export const searchSchema = z.object({
  q: z.string().min(1),
  type: z.enum(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ", "NATIONAL", "DWZ"]).optional(),
});

export type SearchValues = z.infer<typeof searchSchema>;

export const updateRatingsSchema = z.object({
  ratingListId: z.string().min(1),
});

export type UpdateRatingsValues = z.infer<typeof updateRatingsSchema>;
