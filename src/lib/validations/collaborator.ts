import { z } from "zod";

export const addCollaboratorSchema = z.object({
  userId: z.string().min(1),
  permission: z.enum(["FULL", "OPERATIONS"]),
});

export const updateCollaboratorSchema = z.object({
  permission: z.enum(["FULL", "OPERATIONS"]),
});
