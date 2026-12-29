/**
 * Requests of the players-page table (PlayerTable / usePlayerActions).
 *
 * Each function sends exactly the request the inline `fetch(` call in
 * player-table.tsx sent before the split (pinned in
 * __tests__/player-table-api.test.ts) and reads the response the way that
 * call site did, mapped to apiFetch's `parse` / `errorBody` options
 * (docs/plans/client-api-fetch-sweep-guide.md). They return the raw
 * `ApiResult`: toasts, state updates and fallbacks stay at the call site.
 *
 * The re-sort requests are not here: they go through createResortActions
 * (resort-actions.ts), which owns its own injected fetch.
 */
import { apiFetch, type ApiFetchOptions } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import type { Player, RatingListOption } from "./player-table-types";

export interface PlayerTableIo {
  /** Injected fetch (tests); defaults to the global `fetch`, looked up per call. */
  fetchImpl?: ApiFetchOptions["fetchImpl"];
}

/** Success body of POST /players/update-ratings (the fields the toast reads). */
export interface UpdateRatingsResult {
  updated: number;
  matched: number;
  unmatched: number;
  notFoundInList: number;
}

/** GET the non-empty rating lists for the update-ratings dropdown; a failure is not read. */
export function fetchRatingLists({ fetchImpl }: PlayerTableIo = {}) {
  return apiFetch<RatingListOption[]>("/api/rating-lists?nonEmpty=1", { errorBody: "skip", fetchImpl });
}

/** GET the tournament's players; only the status of a failure is used. */
export function fetchPlayers(tournamentId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch<Player[]>(`/api/tournaments/${tournamentId}/players`, { errorBody: "skip", fetchImpl });
}

/** DELETE one player; the error body is read unguarded (`err.error`). */
export function deletePlayer(tournamentId: string, playerId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch(`/api/tournaments/${tournamentId}/players/${playerId}`, {
    method: "DELETE",
    parse: "none",
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * Success body of the PATCH `{ active: true }` of a withdrawn player: the
 * explained notice when a Swiss round was paired without them
 * (REINSTATED_OPEN_ROUND, Altbach FINDING-13). Absent otherwise.
 */
export interface SetPlayerActiveResult {
  notice?: BlockPayload | null;
}

/** PATCH one player's `active` flag (withdraw / reactivate); success body read leniently, error body unguarded. */
export function setPlayerActive(
  tournamentId: string,
  playerId: string,
  active: boolean,
  { fetchImpl, acknowledge = [] }: PlayerTableIo & { acknowledge?: readonly string[] } = {},
) {
  // Reinstating a player a move made active in another tournament of the
  // event answers the explained PLAYER_ACTIVE_ELSEWHERE; accepting resends
  // with the acknowledgement (only sent when there is one).
  return apiFetch<SetPlayerActiveResult | null, BlockErrorBody>(`/api/tournaments/${tournamentId}/players/${playerId}`, {
    method: "PATCH",
    body: acknowledge.length > 0 ? { active, acknowledge: [...acknowledge] } : { active },
    parse: "lenient",
    errorBody: "strict",
    fetchImpl,
  });
}

/** A player "activate all" left withdrawn: a move made them active in another tournament of the event. */
export interface SkippedReinstate {
  id: string;
  name: string;
  tournamentId: string;
  tournamentName: string;
}

/** PATCH one player's Swiss subgroup (`null` clears it); error body read leniently. */
export function assignPlayerSubgroup(
  tournamentId: string,
  playerId: string,
  subgroupId: string | null,
  { fetchImpl }: PlayerTableIo = {},
) {
  return apiFetch(`/api/tournaments/${tournamentId}/players/${playerId}`, {
    method: "PATCH",
    body: { subgroupId },
    parse: "none",
    errorBody: "lenient",
    fetchImpl,
  });
}

/** PATCH one player's Scheveningen group; a failure is silent, so no body is read. */
export function setPlayerGroup(
  tournamentId: string,
  playerId: string,
  group: string,
  { fetchImpl }: PlayerTableIo = {},
) {
  return apiFetch(`/api/tournaments/${tournamentId}/players/${playerId}`, {
    method: "PATCH",
    body: { group },
    parse: "none",
    errorBody: "skip",
    fetchImpl,
  });
}

/**
 * Success body of "activate all": the count, the rows left withdrawn (a move),
 * and — reinstated while a Swiss round is paired without them — the notice
 * naming them (REINSTATED_OPEN_ROUND_SEVERAL, F-A3) with the list.
 */
export interface SetAllPlayersActiveResult {
  count: number;
  skipped?: SkippedReinstate[];
  notice?: BlockPayload | null;
  reinstatedNotInRound?: { id: string; name: string }[];
}

/** PATCH every player's `active` flag; the success body carries `count`. */
export function setAllPlayersActive(tournamentId: string, active: boolean, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch<SetAllPlayersActiveResult>(`/api/tournaments/${tournamentId}/players/bulk-active`, {
    method: "PATCH",
    body: { active },
    errorBody: "lenient",
    fetchImpl,
  });
}

/** DELETE every player of the tournament; the success body carries `count`. */
export function deleteAllPlayers(tournamentId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch<{ count: number }>(`/api/tournaments/${tournamentId}/players`, {
    method: "DELETE",
    errorBody: "lenient",
    fetchImpl,
  });
}

/** POST the Tournament-DWZ snapshot reset (pre-R1 recovery); error body read leniently. */
export function resetRatingSnapshot(tournamentId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch(`/api/tournaments/${tournamentId}/players/reset-rating-snapshot`, {
    method: "POST",
    parse: "none",
    errorBody: "lenient",
    fetchImpl,
  });
}

/** POST a rating-list update; the success body is the breakdown, the error body is read unguarded. */
export function updateRatingsFromList(tournamentId: string, ratingListId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch<UpdateRatingsResult>(`/api/tournaments/${tournamentId}/players/update-ratings`, {
    method: "POST",
    body: { ratingListId },
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * PUT the Scheveningen auto-assign action; `ok` reloads (no success body is
 * read), a refusal's body carries its message or the explained 409 block
 * (SCHEVENINGEN_GROUPS_SCHEDULE_BOUND once a round is paired).
 */
export function autoAssignGroups(tournamentId: string, { fetchImpl }: PlayerTableIo = {}) {
  return apiFetch(`/api/tournaments/${tournamentId}`, {
    method: "PUT",
    body: { action: "autoAssignGroups" },
    parse: "none",
    fetchImpl,
  });
}
