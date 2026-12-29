/**
 * "Send reports now" (docs/plans/player-journey-bundle.md, C1): the
 * tournament-completed mail at once instead of from the daily cron.
 * Pinned by __tests__/notify-completed-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";

export interface CompletedReportsResult {
  sent: number;
  skipped: number;
  failed: number;
}

export function sendCompletedReports(
  tournamentId: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<CompletedReportsResult>> {
  return apiFetch<CompletedReportsResult>(`/api/tournaments/${tournamentId}/notify-completed`, {
    method: "POST",
    fetchImpl,
  });
}
