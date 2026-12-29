import { z } from "zod";

/**
 * `POST /api/tournaments/[id]/copy` (docs/plans/arbiter-flexibility.md,
 * Phase 6). Both options default to false: no body is the plain copy.
 *
 * - `test`: a test copy — flagged, linked to the original, always DRAFT,
 *   refused or skipped by every public / rating / mail / aggregate surface.
 * - `withRounds`: also copy the rounds, games and results (and the stage
 *   pipeline's state); only together with `test` (COPY_ROUNDS_NEEDS_TEST).
 */
export const tournamentCopySchema = z.object({
  test: z.boolean().optional(),
  withRounds: z.boolean().optional(),
});

export type TournamentCopyOptions = z.infer<typeof tournamentCopySchema>;
