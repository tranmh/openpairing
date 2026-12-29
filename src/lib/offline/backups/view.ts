/**
 * What the Offline & Sync page shows of the local backups (docs/plans/
 * offline-single-binary.md, Phase 5 A): the backups (newest first), the
 * restore that waits for the next start, the disk space they take. Read by
 * the server from the data directory; the launcher writes them.
 */
import { offlineDataLayout } from "../paths";
import { readRestoreRequest, type RestoreRequest } from "./restore";
import { backupsDiskUse, listBackups, summarize, type BackupSummary } from "./store";

export interface BackupsView {
  backups: BackupSummary[];
  pending: RestoreRequest | null;
  diskBytes: number;
  dir: string;
}

export async function backupsView(root: string = offlineDataLayout().root): Promise<BackupsView> {
  const [all, pending, diskBytes] = await Promise.all([listBackups(root), readRestoreRequest(root), backupsDiskUse(root)]);
  return { backups: all.map(summarize), pending, diskBytes, dir: offlineDataLayout().backups };
}
