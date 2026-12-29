/**
 * "Export DWZ" asks first (altbach-day FINDING-36): `GET …/export/dwz?check=1`
 * answers `{ ok }` or the issues the download would refuse with, so the
 * overview explains them in place. Pinned by __tests__/dwz-export-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
// Type-only: the builder itself stays out of the client bundle.
import type { DwzExportCheck } from "@/lib/export/dwz-export";

export function dwzExportUrl(tournamentId: string): string {
  return `/api/tournaments/${tournamentId}/export/dwz`;
}

export function checkDwzExport(
  tournamentId: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<DwzExportCheck>> {
  return apiFetch<DwzExportCheck>(`${dwzExportUrl(tournamentId)}?check=1`, {
    headers: { Accept: "application/json" },
    fetchImpl,
  });
}
