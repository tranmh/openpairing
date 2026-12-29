/**
 * The foreign keys through which a round-creating transaction names rows it
 * read before its transaction: the players of a Pairing / BoardPairing, the
 * teams of a TeamPairing, the players / teams of the StageSlot rows a
 * round-robin round 1 freezes (`replaceStageSlots`), and the stage and
 * tournament of the Round itself.
 *
 * A player (or team) deleted after generation read its engine input makes
 * the insert of its pairing (or stage slot) fail the foreign key: the
 * insert's FK check waits on the deletion's row lock (src/lib/rounds/
 * player-deletion.ts, src/lib/rounds/team-deletion.ts) and then finds the
 * row gone. A backup restore deletes and recreates the
 * players, teams and stages; a tournament DELETE removes everything (both
 * lock those rows first, src/lib/rounds/tournament-wide.ts), so a
 * generation that waited on them fails the Round insert's stage or
 * tournament key. The transaction has rolled back, nothing was written; the
 * rounds POST answers it like `markStageActive`'s participant refusal (409
 * participantsChangedDuringGeneration — the arbiter generates again on the
 * current field, or finds the tournament gone) instead of a 500. Any other
 * FK violation (the round of a pairing, …) is not this race and stays a 500.
 */
const PARTICIPANT_FKS = new Set([
  "Pairing_whitePlayerId_fkey",
  "Pairing_blackPlayerId_fkey",
  "BoardPairing_whitePlayerId_fkey",
  "BoardPairing_blackPlayerId_fkey",
  "TeamPairing_homeTeamId_fkey",
  "TeamPairing_awayTeamId_fkey",
  "StageSlot_playerId_fkey",
  "StageSlot_teamId_fkey",
  "Round_stageId_fkey",
  "Round_tournamentId_fkey",
]);

/**
 * Prisma's P2003 (FK violation) on one of the foreign keys above. A match is
 * logged (`console.warn`, the server log): the 409 it turns into does not
 * alert the admin, and a violation that is not this race — a bug writing a
 * stale id — must still leave a trace.
 */
export function isParticipantForeignKeyViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null || (err as { code?: unknown }).code !== "P2003") return false;
  const meta = (err as { meta?: Record<string, unknown> }).meta ?? {};
  const adapter = meta.driverAdapterError as { cause?: { constraint?: { index?: unknown } } } | undefined;
  const constraint = adapter?.cause?.constraint?.index ?? meta.field_name ?? meta.constraint;
  if (typeof constraint !== "string" || !PARTICIPANT_FKS.has(constraint)) return false;
  console.warn(
    `[round-generation] foreign key ${constraint} failed; answered 409 participantsChangedDuringGeneration (a participant, stage or the tournament was deleted while the round was generated)`,
  );
  return true;
}
