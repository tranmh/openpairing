/**
 * Requests of the explained-block UI. Pinned by __tests__/blocks-api.test.ts
 * (URL, method, body); `fetchImpl` is the test seam (see
 * src/components/CLAUDE.md, "Client data access").
 */
import { apiFetch, type ApiErrorBody, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockPayload } from "@/lib/blocks/response";
import type { Readiness } from "./blocks-logic";

type FetchImpl = ApiFetchOptions["fetchImpl"];

/** An error answer that may carry an explained block. */
export interface BlockErrorBody extends ApiErrorBody {
  code?: string;
  block?: BlockPayload;
}

/** GET the next round's readiness (why-blocked panel). A failure is shown as "no panel", so the body is skipped. */
export function getReadiness(
  tournamentId: string,
  fetchImpl?: FetchImpl,
  signal?: AbortSignal,
): Promise<ApiResult<Readiness>> {
  return apiFetch<Readiness>(`/api/tournaments/${tournamentId}/rounds/next/readiness`, {
    errorBody: "skip",
    fetchImpl,
    signal,
  });
}

/**
 * PATCH `{ action: "forceComplete", acknowledge }`: complete a stuck round
 * (open games become 0–0 double forfeits). Without the acknowledgement the
 * server answers the FORCE_COMPLETE_ROUND block. The success body (the round)
 * is not read: the caller reloads what it shows.
 */
export function forceCompleteRound(
  tournamentId: string,
  roundNumber: number,
  acknowledge: readonly string[],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined, BlockErrorBody>> {
  return apiFetch<undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    method: "PATCH",
    body: acknowledge.length > 0
      ? { action: "forceComplete", acknowledge: [...acknowledge] }
      : { action: "forceComplete" },
    parse: "none",
    errorBody: "lenient",
    fetchImpl,
  });
}
