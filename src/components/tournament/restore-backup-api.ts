/**
 * Requests of the two restore UIs (restore-backup-dialog.tsx: an uploaded
 * file; backup-list.tsx: a stored backup) and of the workaround of their
 * explained blocks RESTORE_TEST_COPY_OVER_REAL and RESTORE_OTHER_TOURNAMENT
 * (the latter accepted by resending with its ack): import the backup as a new
 * tournament (`POST /api/tournaments/import` — a test copy's backup imports
 * as a test copy). Pinned by __tests__/restore-backup-api.test.ts; `fetchImpl`
 * is the test seam (src/components/CLAUDE.md, "Client data access").
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { RestoreNotes } from "@/lib/restore-notes";

/** A restore's answer: `restoreNotes` = what could not come back as it was (team leagues, Phase 5 review m21). */
export interface RestoreResult {
  success: true;
  restoreNotes?: RestoreNotes;
}

type FetchImpl = ApiFetchOptions["fetchImpl"];

/**
 * Restore an uploaded backup file over the tournament. `acks`: the blocks the
 * arbiter accepted (RESTORE_OTHER_TOURNAMENT), sent as the body's
 * `acknowledge` next to the backup's sections.
 */
export function restoreFromUpload(
  tournamentId: string,
  data: unknown,
  acks: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<RestoreResult | undefined, BlockErrorBody>> {
  const body =
    acks.length > 0 && data !== null && typeof data === "object"
      ? { ...(data as Record<string, unknown>), acknowledge: [...acks] }
      : data;
  return apiFetch<RestoreResult | undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/restore`, {
    method: "POST",
    body,
    parse: "lenient",
    errorBody: "strict",
    fetchImpl,
  });
}

/** Restore one of the tournament's stored backups. */
export function restoreStoredBackup(
  tournamentId: string,
  backupId: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<RestoreResult | undefined, BlockErrorBody>> {
  return apiFetch<RestoreResult | undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/backups/${backupId}`, {
    method: "POST",
    parse: "lenient",
    errorBody: "strict",
    fetchImpl,
  });
}

/** The backup to import: the uploaded file's JSON, or a stored backup (downloaded first). */
export type BackupSource = { data: unknown } | { tournamentId: string; backupId: string };

/** Import a backup as a new tournament; answers the new tournament's id. */
export async function importBackupAsNewTournament(
  source: BackupSource,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ id: string }>> {
  let data: unknown;
  if ("data" in source) {
    data = source.data;
  } else {
    const download = await apiFetch<unknown>(
      `/api/tournaments/${source.tournamentId}/backups/${source.backupId}`,
      { errorBody: "lenient", fetchImpl },
    );
    if (!download.ok) return download;
    data = download.data;
  }
  return apiFetch<{ id: string }>("/api/tournaments/import", {
    method: "POST",
    body: data,
    errorBody: "lenient",
    fetchImpl,
  });
}
