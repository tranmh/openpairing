/**
 * The requests of the Backups card (docs/plans/offline-single-binary.md,
 * Phase 5 A): `/api/offline/local/backups`.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BackupsView } from "@/lib/offline/backups/view";

type F = ApiFetchOptions["fetchImpl"];

export const BACKUPS_URL = "/api/offline/local/backups";
export const EXPORT_EVERYTHING_URL = "/api/offline/local/export-everything";

export function requestRestore(backupId: string, fetchImpl?: F): Promise<ApiResult<{ backups: BackupsView }>> {
  return apiFetch(BACKUPS_URL, { method: "POST", body: { backupId }, fetchImpl });
}

export function cancelRestore(fetchImpl?: F): Promise<ApiResult<{ backups: BackupsView }>> {
  return apiFetch(BACKUPS_URL, { method: "DELETE", fetchImpl });
}
