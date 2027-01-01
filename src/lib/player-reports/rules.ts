/** What a player may tell the arbiter during a round (docs/plans/tournament-day.md). Pure. */
import { z } from "zod";
import type { GameResult } from "@/generated/prisma/client";

export type ReportKind = "LATE" | "CANCEL" | "WITHDRAW";

const playerId = z.string().min(1).max(60);
const reason = z.string().trim().max(500).optional();
export const playerReportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("LATE"), playerId, gameId: z.string().min(1).max(60), minutes: z.number().int().min(1).max(240), reason }),
  // `confirmed`: the player has read what follows and said yes.
  z.object({ kind: z.literal("CANCEL"), playerId, gameId: z.string().min(1).max(60), confirmed: z.literal(true), reason }),
  z.object({ kind: z.literal("WITHDRAW"), playerId, confirmed: z.literal(true), reason }),
]);
export type PlayerReportInput = z.infer<typeof playerReportSchema>;

export const LATE_CHOICES = [5, 10, 15] as const;

/** A delay beyond the grace period: said before it is sent. The grace period stays as it is. */
export const exceedsGrace = (minutes: number, graceMinutes: number | null): boolean => graceMinutes !== null && minutes > graceMinutes;

const RESULTS = ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"] as const satisfies readonly GameResult[];
export const reportDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), result: z.enum(RESULTS).optional() }),
  z.object({ action: z.literal("undo") }),
]);
export type ReportDecision = z.infer<typeof reportDecisionSchema>;
export type DecisionResult = (typeof RESULTS)[number];

/** The result offered first for a cancelled game: the opponent wins without play. */
export const forfeitOf = (playerIsWhite: boolean): DecisionResult => (playerIsWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT");
