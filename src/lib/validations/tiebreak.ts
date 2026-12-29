import { z } from "zod";
import { TiebreakType } from "@/generated/prisma/enums";

export const tiebreakConfigItemSchema = z.object({
  // Must be a real TiebreakType: the PUT route casts `item.type as
  // TiebreakType` straight into tiebreakConfig.createMany, and the column is
  // a Postgres enum — an unknown string made Prisma throw a
  // PrismaClientValidationError (500) instead of a validation 400.
  type: z.enum(TiebreakType),
  priority: z.number().int().positive(),
  parameters: z.record(z.string(), z.unknown()).nullish(),
});

export const tiebreakConfigPutSchema = z.object({
  // TiebreakConfig is unique on (tournamentId, priority): a repeated priority
  // made the replacing createMany fail (a 500) and the order is ambiguous.
  tiebreaks: z.array(tiebreakConfigItemSchema).refine(
    (items) => new Set(items.map((t) => t.priority)).size === items.length,
    { message: "Each tiebreak priority may be used only once" },
  ),
});

export type TiebreakConfigPutInput = z.infer<typeof tiebreakConfigPutSchema>;
