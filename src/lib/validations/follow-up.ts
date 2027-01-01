import { z } from "zod";
import { TournamentType } from "@/generated/prisma/enums";

const bracket = z.enum(["WINNER", "LOSER"]).nullable().optional().describe("Double elimination: starts in the upper (WINNER) or lower (LOSER) bracket");

/** `PUT /api/tournaments/[id]/follow-ups`: the whole list. Gaps and overlaps are allowed while editing. */
export const followUpRulesSchema = z.object({
  rules: z
    .array(
      z
        .object({
          from: z.number().int().min(1).max(500),
          to: z.number().int().min(1).max(500).nullable().describe("Null = to the end, however many play"),
          best: z.number().int().min(1).max(500).nullable().optional().describe("Only the best N of these places, compared across the groups by points scored of points possible"),
          targetId: z.string().nullable().describe("The further stage; null = eliminated"),
          bracket,
        })
        .refine((r) => r.to === null || r.from <= r.to),
    )
    .max(200),
});

/** `POST /api/tournaments/[id]/follow-ups`: one more stage. */
export const followUpCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(TournamentType),
  rounds: z.number().int().min(1).max(99).optional(),
  doubleElimination: z.boolean().optional(),
});

/** `POST /api/tournaments/[id]/follow-ups/transfer`: everybody who goes on; the others are eliminated. */
export const followUpTransferSchema = z.object({
  assignments: z.array(z.object({ id: z.string(), targetId: z.string(), bracket })).max(500),
});
