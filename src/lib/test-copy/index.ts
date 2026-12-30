/**
 * Test copies (docs/plans/arbiter-flexibility.md, Phase 6).
 *
 * A test copy is a rehearsal copy of a real tournament: the arbiter fills its
 * rounds with random results and watches pairing, standings and conversion
 * behave. It must never look like a real tournament to anyone else, so it is
 * always DRAFT and every outward-facing or aggregate surface refuses or skips
 * it (the surface sweep table in the plan lists each one).
 *
 * Pure: the filters and the explained blocks those surfaces answer with.
 */
import type { BlockInstance } from "@/lib/blocks/response";
import { isAdminTier } from "@/lib/roles";

/** Prisma `where` fragment that keeps real tournaments only. */
export const REAL_TOURNAMENT = { isTestCopy: false } as const;

/** The same fragment for a relation filter on `tournament`. */
export const ON_REAL_TOURNAMENT = { tournament: REAL_TOURNAMENT } as const;

/** Publishing / changing the visibility of a test copy. */
export function testCopyNotPublicBlock(): BlockInstance {
  return {
    code: "TEST_COPY_NOT_PUBLIC",
    error: { ns: "tournamentApi", key: "testCopyNotPublic" },
  };
}

/** A rating submission (DWZ / FIDE) of a test copy. */
export function testCopyRatingExportBlock(originalId: string | null): BlockInstance {
  return {
    code: "TEST_COPY_RATING_EXPORT",
    error: { ns: "tournamentApi", key: "testCopyRatingExport" },
    workarounds: originalId ? ["openOriginal"] : [],
    ...(originalId ? { workaroundParams: { openOriginal: { tournamentId: originalId } } } : {}),
  };
}

/** An email the arbiter asked a test copy to send. */
export function testCopyNoMailBlock(originalId: string | null): BlockInstance {
  return {
    code: "TEST_COPY_NO_MAIL",
    error: { ns: "tournamentApi", key: "testCopyNoMail" },
    workarounds: originalId ? ["openOriginal"] : [],
    ...(originalId ? { workaroundParams: { openOriginal: { tournamentId: originalId } } } : {}),
  };
}

/** `withRounds` without `test` on the copy route. */
export function copyRoundsNeedsTestBlock(): BlockInstance {
  return {
    code: "COPY_ROUNDS_NEEDS_TEST",
    error: { ns: "tournamentApi", key: "copyRoundsNeedsTest" },
  };
}

/**
 * A test copy's backup restored over a real tournament (both restore routes):
 * its random results would become real games. `null` when the restore may go
 * on — a real backup anywhere, a test copy's backup over a test copy. The
 * backup's flag is `tournament.isTestCopy` (src/lib/backup.ts); a backup
 * without it predates test copies and is a real tournament's. The target's
 * flag comes from its database row, never from the request.
 */
export function restoreTestCopyOverRealBlock(
  target: { name: string; isTestCopy: boolean },
  backupTournament: Readonly<Record<string, unknown>>,
): BlockInstance | null {
  if (backupTournament.isTestCopy !== true || target.isTestCopy) return null;
  return {
    code: "RESTORE_TEST_COPY_OVER_REAL",
    error: { ns: "tournamentApi", key: "restoreTestCopyOverReal" },
    params: { name: target.name },
  };
}

/**
 * Whether a tournament's results are only practice: a test copy, and every
 * tournament of a local test app (a development server started with
 * ROUND_SIMULATION=on; a production build never reads the switch).
 */
export function isPracticeTournament(tournament: { isTestCopy: boolean }): boolean {
  return tournament.isTestCopy === true || (process.env.NODE_ENV === "development" && process.env.ROUND_SIMULATION === "on");
}

/** Whether a user with write access may simulate a round: practice tournaments, administrators any. */
export function canSimulateRounds(tournament: { isTestCopy: boolean }, role: string | null | undefined): boolean {
  return isPracticeTournament(tournament) || (role != null && isAdminTier(role));
}

/** Random results asked of a real tournament. */
export function fillRandomNotTestCopyBlock(name: string): BlockInstance {
  return {
    code: "FILL_RANDOM_NOT_TEST_COPY",
    error: { ns: "tournamentApi", key: "fillRandomNotTestCopy" },
    params: { name },
  };
}
