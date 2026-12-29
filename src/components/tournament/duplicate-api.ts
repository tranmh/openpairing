/**
 * `POST /api/tournaments/[id]/copy` of the "Duplicate" dialog. The request is
 * pinned by __tests__/duplicate-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";

export function copyTournament(
  tournamentId: string,
  body: { test: true; withRounds: boolean } | undefined,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<{ id: string; isTestCopy?: boolean }, BlockErrorBody>> {
  return apiFetch<{ id: string; isTestCopy?: boolean }, BlockErrorBody>(`/api/tournaments/${tournamentId}/copy`, {
    method: "POST",
    ...(body ? { body } : {}),
    fetchImpl,
  });
}
