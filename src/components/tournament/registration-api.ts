/**
 * Requests of the registration review (player and team registrations):
 * approve / reject one, or many players at once. An approval may answer an
 * explained block (ENTRY_TOURNAMENT_COMPLETED for a finished tournament, the
 * FIDE-mode late-entry block); the callers run them through `useBlockedAction`
 * (F-B10), so the acknowledgements accepted in its dialog are resent as
 * `acknowledge`. Pinned by __tests__/registration-api.test.ts (URL, method,
 * body); `fetchImpl` is the test seam (src/components/CLAUDE.md). Toasts stay
 * at the call site.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";

type FetchImpl = ApiFetchOptions["fetchImpl"];
export type ReviewStatus = "APPROVED" | "REJECTED";

function reviewBody<T extends object>(body: T, acknowledge: readonly string[]): T & { acknowledge?: string[] } {
  return { ...body, ...(acknowledge.length > 0 ? { acknowledge: [...acknowledge] } : {}) };
}

/** PATCH one player registration. The success body is not read (the page refreshes). */
export function reviewRegistration(
  tournamentId: string,
  registrationId: string,
  status: ReviewStatus,
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined, BlockErrorBody>> {
  return apiFetch<undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/registrations/${registrationId}`, {
    method: "PATCH",
    body: reviewBody({ status }, acknowledge),
    parse: "none",
    errorBody: "strict",
    fetchImpl,
  });
}

/** POST many player registrations at once (all or nothing, F-B9). */
export function reviewRegistrationsBulk(
  tournamentId: string,
  ids: readonly string[],
  status: ReviewStatus,
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ processed: number }, BlockErrorBody>> {
  return apiFetch<{ processed: number }, BlockErrorBody>(`/api/tournaments/${tournamentId}/registrations/bulk`, {
    method: "POST",
    body: reviewBody({ ids: [...ids], status }, acknowledge),
    errorBody: "strict",
    fetchImpl,
  });
}

/** PATCH one team registration. The success body is not read (the page refreshes). */
export function reviewTeamRegistration(
  tournamentId: string,
  registrationId: string,
  status: ReviewStatus,
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined, BlockErrorBody>> {
  return apiFetch<undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/team-registrations/${registrationId}`, {
    method: "PATCH",
    body: reviewBody({ status }, acknowledge),
    parse: "none",
    errorBody: "strict",
    fetchImpl,
  });
}
