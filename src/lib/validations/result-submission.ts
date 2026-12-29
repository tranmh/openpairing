import { z } from "zod";

export const resultSubmissionSchema = z.object({
  pairingId: z.string().min(1),
  claimedResult: z.enum(["WHITE_WIN", "BLACK_WIN", "DRAW"]),
  playerId: z.string().min(1),
});

export type ResultSubmissionValues = z.infer<typeof resultSubmissionSchema>;

export const resultConfirmSchema = z.object({
  resultSubmissionId: z.string().min(1),
});

export const resultDisputeSchema = z.object({
  resultSubmissionId: z.string().min(1),
});

export const resultSubmissionApprovalSchema = z.object({
  action: z.enum(["APPROVE", "OVERRIDE"]),
  result: z.enum([
    "WHITE_WIN",
    "BLACK_WIN",
    "DRAW",
    "WHITE_WIN_FORFEIT",
    "BLACK_WIN_FORFEIT",
    "DOUBLE_FORFEIT",
    "DRAW_FORFEIT",
    "NOT_PLAYED",
  ]).optional(),
});
