/**
 * Requests of the check-in dashboard (CheckInDashboard). Pinned by
 * __tests__/check-in-api.test.ts; `fetchImpl` is the test seam.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";

/**
 * POST "mark absent": withdraw every active player without a check-in. The
 * JSON Content-Type header is sent without a body, as before. The error body
 * is read: after a played round the server answers the explained
 * MARK_ABSENT_AFTER_ROUND block (409).
 */
export function postMarkAbsent(
  tournamentId: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<{ markedInactive: number }, BlockErrorBody>> {
  return apiFetch<{ markedInactive: number }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/check-ins/mark-absent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      errorBody: "lenient",
      fetchImpl,
    },
  );
}
