import { z } from "zod";

/**
 * Bodies of the match report routes (team leagues, Phase 5;
 * src/lib/league/match-report.ts): a captain's report
 * (`POST /api/league/teams/[teamId]/matches/[matchId]/report`) and the
 * director's (`POST /api/tournaments/[id]/team-matches/[matchId]/report`).
 */

/** The decided results a board may get from a report (NOT_PLAYED is no report). */
export const REPORTABLE_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
] as const;
export type ReportableResult = (typeof REPORTABLE_RESULTS)[number];

const boardResult = z.object({
  boardPairingId: z.string().min(1).max(64),
  result: z.enum(REPORTABLE_RESULTS),
});

const uniqueBoards = <T extends { boardPairingId: string }>(rows: readonly T[]) =>
  new Set(rows.map((r) => r.boardPairingId)).size === rows.length;

const boardResults = z
  .array(boardResult)
  .min(1)
  .max(64)
  .refine(uniqueBoards, { message: "Each board at most once" });

/** A captain's (or deputy's) report action. */
export const captainReportSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enter"), results: boardResults }),
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("dispute"),
    reason: z.string().trim().min(1).max(2000),
    boards: z
      .array(z.object({ boardPairingId: z.string().min(1).max(64), claimedResult: z.enum(REPORTABLE_RESULTS) }))
      .min(1)
      .max(64)
      .refine(uniqueBoards, { message: "Each board at most once" }),
  }),
]);
export type CaptainReportBody = z.infer<typeof captainReportSchema>;

/** The director's report action. */
export const directorReportSchema = z.discriminatedUnion("action", [
  // Approve the report as it stands, or with corrections (written through the result entry).
  z.object({ action: z.literal("approve"), results: boardResults.optional() }),
  // Set (a result) or clear (null) the official score of boards.
  z.object({
    action: z.literal("official"),
    boards: z
      .array(z.object({ boardPairingId: z.string().min(1).max(64), officialResult: z.enum(REPORTABLE_RESULTS).nullable() }))
      .min(1)
      .max(64)
      .refine(uniqueBoards, { message: "Each board at most once" }),
  }),
  // League WTO port, phase 4: apply (or lift) the sanction one side's findings call for
  // (§ 15 (4) Satz 1 the whole match, § 15 (3) Satz 3 the boards nominated too low).
  z.object({ action: z.literal("sanction"), side: z.enum(["home", "away"]), lift: z.boolean().optional() }),
]);
export type DirectorReportBody = z.infer<typeof directorReportSchema>;
