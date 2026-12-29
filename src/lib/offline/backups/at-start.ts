/**
 * What the launcher does with the backups at every start, before the server
 * (docs/plans/offline-single-binary.md, Phase 5 A), under the data
 * directory's lock:
 *
 *   1. an interrupted restore is finished or undone (`recoverRestore`);
 *   2. leftovers of an interrupted backup are removed;
 *   3. a restore the page requested is carried out (`runPendingRestore`);
 *   4. a backup when `db/` or `images/` changed since the newest one — so
 *      the data a migration starts from is always in a backup: the server
 *      applies the migrations right after this, and either the data changed
 *      (backed up now) or it equals the newest backup;
 *   5. the retention rule.
 *
 * A failed backup does not stop the start when this version made the
 * newest backup (no migration runs: only the newest changes are not in a
 * backup yet; the console says so). After an update (the newest backup is
 * another version's, or there is none) a failed backup stops the start
 * with BACKUP_FAILED: no migration without a backup of the data it changes.
 */
import { lstat } from "node:fs/promises";
import path from "node:path";
import { cancelRestoreRequest, readRestoreRequest, recoverRestore, restoreSwapBegun, runPendingRestore, type RestoreOutcome } from "./restore";
import { createBackup, dataChangedSince, listBackups, pruneBackups, removePartialBackups, type BackupManifest } from "./store";

export interface StartBackupResult {
  restore: RestoreOutcome;
  recovered: string | null;
  backup: BackupManifest | null;
  /** The backup failed; `fatal`: after an update (the start must stop). */
  failed: { error: unknown; fatal: boolean } | null;
  pruned: string[];
}

export interface StartBackupOptions {
  appVersion: string;
  now?: Date;
  log?: (line: string) => void;
  onProgress?: (phase: "backup" | "restore", done: number, total: number) => void;
}

export async function backupsAtStart(root: string, options: StartBackupOptions): Promise<StartBackupResult> {
  const log = options.log ?? (() => undefined);
  const now = options.now ?? new Date();
  const recovered = await recoverRestore(root, log);
  const partials = await removePartialBackups(root);
  if (partials.length > 0) log(`removed interrupted backups: ${partials.join(", ")}`);
  let restore: RestoreOutcome;
  try {
    restore = await runPendingRestore(root, {
      appVersion: options.appVersion,
      now,
      log,
      onProgress: (d, t) => options.onProgress?.("restore", d, t),
    });
  } catch (error) {
    // Swap begun (journal written): only the next start's recovery may touch the data — stop here.
    if (await restoreSwapBegun(root)) throw error;
    // Before the swap nothing of the data changed: drop the request (it would fail again at every start) and go on.
    const pending = await readRestoreRequest(root);
    await cancelRestoreRequest(root);
    await recoverRestore(root, log);
    const reason = error instanceof Error ? error.message : String(error);
    log(`restore failed before the swap, the current data stays: ${reason}`);
    restore = { kind: "failed", backupId: pending?.backupId ?? "?", reason };
  }

  let backup: BackupManifest | null = null;
  let failed: StartBackupResult["failed"] = null;
  const hasDb = await lstat(path.join(/*turbopackIgnore: true*/ root, "db", "global", "pg_control")).then(
    () => true,
    () => false,
  );
  const latest = (await listBackups(root))[0] ?? null;
  if (hasDb && restore.kind !== "restored" && (await dataChangedSince(root, latest))) {
    try {
      backup = await createBackup(root, { kind: "start", appVersion: options.appVersion, now, log, onProgress: (d, t) => options.onProgress?.("backup", d, t) });
    } catch (error) {
      const fatal = !latest || latest.appVersion !== options.appVersion;
      log(`backup failed${fatal ? " (after an update: the start stops)" : ""}: ${error instanceof Error ? error.message : String(error)}`);
      failed = { error, fatal };
    }
  }
  let pruned: string[] = [];
  if (!failed) {
    const pending = await readRestoreRequest(root);
    pruned = await pruneBackups(root, now, undefined, new Set(pending ? [pending.backupId] : []));
    if (pruned.length > 0) log(`removed old backups: ${pruned.join(", ")}`);
  }
  return { restore, recovered, backup, failed, pruned };
}
