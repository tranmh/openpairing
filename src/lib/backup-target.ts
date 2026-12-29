/**
 * Whose backup is restored where (altbach-day FINDING-26, and the user-link
 * rule of `BackupWriteContext`, src/lib/backup-fields.ts).
 *
 * A backup written since FINDING-26 names the tournament it was taken of
 * (`tournament.id`). Restored onto that tournament it is an undo; onto any
 * other it replaces a tournament with a different one, which the restore
 * asks first (RESTORE_OTHER_TOURNAMENT, class i: the arbiter may accept, or
 * import the backup as a new tournament). An older backup names no
 * tournament: a stored one belongs to its row's tournament; an uploaded one
 * counts as this tournament's only when its type, its name AND its start
 * date (`dateFrom`) are this tournament's. Name and type alone are no proof:
 * last year's "Stadtmeisterschaft" has them too, and restoring its profile
 * links and claim codes here would hand this year's players to last year's
 * accounts. Without a start date on both sides it counts as another
 * tournament's backup (asked first; restored without links).
 *
 * Pure: the caller reads the target row and its counts.
 */
import type { BlockInstance } from "@/lib/blocks/response";

/** The tournament a backup says it was taken of; null for an older backup. */
export function backupSourceId(backupTournament: Readonly<Record<string, unknown>>): string | null {
  return typeof backupTournament.id === "string" && backupTournament.id !== "" ? backupTournament.id : null;
}

/** A start date as its time value; null when absent or unreadable. */
function dayValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const time = (value instanceof Date ? value : new Date(String(value))).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * The backup is `targetId`'s own: its id says so, or — an older backup
 * without one — it is a stored backup of the target (`stored`), or an
 * uploaded one of the target's type, name and start date.
 */
export function isOwnBackup(
  target: { id: string; name: string; type: string; dateFrom?: Date | string | null },
  backupTournament: Readonly<Record<string, unknown>>,
  opts: { stored: boolean },
): boolean {
  const source = backupSourceId(backupTournament);
  if (source !== null) return source === target.id;
  if (opts.stored) return true;
  const start = dayValue(target.dateFrom);
  return (
    backupTournament.type === target.type &&
    backupTournament.name === target.name &&
    start !== null &&
    dayValue(backupTournament.dateFrom) === start
  );
}

export interface RestoreTargetSummary {
  id: string;
  name: string;
  type: string;
  dateFrom?: Date | string | null;
  players: number;
  rounds: number;
}

/**
 * Another tournament's backup over this one: the explained block naming
 * both (name, type, players, rounds), or null when the backup is the
 * target's own (`isOwnBackup`).
 */
export function restoreOtherTournamentBlock(
  target: RestoreTargetSummary,
  backup: {
    tournament: Readonly<Record<string, unknown>>;
    players?: readonly unknown[];
    rounds?: readonly unknown[];
  },
  opts: { stored: boolean },
): BlockInstance | null {
  if (isOwnBackup(target, backup.tournament, opts)) return null;
  return {
    code: "RESTORE_OTHER_TOURNAMENT",
    error: { ns: "tournamentApi", key: "restoreOtherTournament" },
    params: {
      name: target.name,
      type: target.type,
      players: target.players,
      rounds: target.rounds,
      backupName: String(backup.tournament.name ?? ""),
      backupType: String(backup.tournament.type ?? ""),
      backupPlayers: backup.players?.length ?? 0,
      backupRounds: backup.rounds?.length ?? 0,
    },
  };
}
