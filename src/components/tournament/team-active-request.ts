/**
 * PATCH /api/tournaments/[id]/teams/[teamId] { active } from the team list:
 * withdraw (false) or reinstate (true) a team (docs/plans/arbiter-flexibility.md,
 * Phase 2). A withdrawn team is never paired again; its played matches stay.
 * Pinned by __tests__/team-active-request.test.ts; `fetchImpl` is the test seam.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockPayload } from "@/components/blocks/blocks-logic";

/**
 * Success body: a team reinstated while a Swiss team round is paired without
 * it carries the explained notice REINSTATED_OPEN_ROUND (F-A3).
 */
export interface TeamActiveResult {
  notice?: BlockPayload | null;
}

export function patchTeamActive(
  tournamentId: string,
  teamId: string,
  active: boolean,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
  acknowledge: readonly string[] = [],
): Promise<ApiResult<TeamActiveResult | null>> {
  return apiFetch<TeamActiveResult | null>(`/api/tournaments/${tournamentId}/teams/${teamId}`, {
    method: "PATCH",
    // League WTO port, phase 5: a reinstatement over changed forfeits is an
    // explained block (TEAM_REINSTATE_RESULTS_CHANGED); accepted, its ack is sent.
    body: acknowledge.length > 0 ? { active, acknowledge: [...acknowledge] } : { active },
    parse: "lenient",
    errorBody: "lenient",
    fetchImpl,
  });
}

/**
 * The withdraw dialog (review finding 2 of Phase 2b): withdraw with or
 * without a named round (`{ active: false, withdrawnAfterRound? }`), or
 * correct the round of a team already withdrawn (`{ withdrawnAfterRound }`,
 * null = back to the inference from its last appearance).
 */
export function patchTeamWithdrawal(
  tournamentId: string,
  teamId: string,
  body: { active?: false; withdrawnAfterRound?: number | null },
  fetchImpl?: ApiFetchOptions["fetchImpl"],
  acknowledge: readonly string[] = [],
): Promise<ApiResult<TeamActiveResult | null>> {
  return apiFetch<TeamActiveResult | null>(`/api/tournaments/${tournamentId}/teams/${teamId}`, {
    method: "PATCH",
    // League WTO port, phase 5 (SVW WTO § 8 (2)): the treatment is an
    // explained block (TEAM_WITHDRAWAL_STRUCK / _FORFEIT_REST); accepted, its ack is sent.
    body: acknowledge.length > 0 ? { ...body, acknowledge: [...acknowledge] } : body,
    parse: "lenient",
    errorBody: "lenient",
    fetchImpl,
  });
}
