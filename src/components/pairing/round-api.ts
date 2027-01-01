/**
 * Round I/O of the dashboard pairing views (PairingsView, TeamPairingsView,
 * KnockoutView).
 *
 * Each function's request (URL, method, headers, body bytes) is pinned by
 * __tests__/round-api.test.ts, and each reads the response the way its caller
 * needs through apiFetch's `parse` / `errorBody` options (see
 * src/components/CLAUDE.md, "Client data access"). The result is apiFetch's
 * `ApiResult`, so the views keep their own branch structure, toasts and i18n
 * keys.
 *
 * `fetchImpl` is the test seam; when omitted apiFetch looks up the global
 * `fetch` per call.
 */
import { apiFetch, type ApiErrorBody, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { MatchSection } from "@/lib/match-format/sections";
import type { PairingDiff } from "./pairing-editor-logic";
import type { RoundData } from "./pairing-types";
import { roundsUrl, type GenerateRoundOptions } from "./sort-warning-actions";
import type { BlockPayload } from "@/lib/blocks/response";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { TeamPairingsBody } from "./match-editor-logic";
import type { RoundPreviewData } from "./round-preview-logic";
import type { PlayerCard } from "@/lib/player-card";

type FetchImpl = ApiFetchOptions["fetchImpl"];

/** What the rounds POST answers on a refused generation (all three views read it). */
export interface GenerateRoundErrorBody extends ApiErrorBody {
  code?: string;
  /** NO_RATING_FOR_DISPLAY: unrated participants (round-1 lottery prompt). */
  count?: number;
  affectedNames?: string[];
  details?: string[];
  /** Knockout: tied matches that need a manual decision. */
  tiedMatches?: unknown;
  roundNumber?: number;
  /** An explained block (docs/plans/arbiter-flexibility.md): reason, consequence, ack, workarounds. */
  block?: BlockPayload;
}

/**
 * GET one round (pairings + scoresBefore / teamScoresBefore). One-argument
 * `fetch(url)` unless a `signal` is given (the round loader aborts a
 * superseded load, see round-loader.ts); a failed load is ignored by every
 * caller, so the error body is not read.
 */
export function getRound<R = RoundData>(
  tournamentId: string,
  roundNumber: number,
  fetchImpl?: FetchImpl,
  signal?: AbortSignal,
): Promise<ApiResult<R>> {
  return apiFetch<R>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    errorBody: "skip",
    fetchImpl,
    signal,
  });
}

/**
 * POST the next round(s) (`?force=1` after "continue anyway",
 * `?unratedLottery=1` after the round-1 lottery prompt, `?ack=` after
 * accepting an explained block, `?engine=` to try the other engine). The
 * error body is read strictly (`await res.json()` in all three views) and
 * handed on whole.
 */
export function generateRound<T>(
  tournamentId: string,
  opts: GenerateRoundOptions = {},
  fetchImpl?: FetchImpl,
): Promise<ApiResult<T, GenerateRoundErrorBody>> {
  return apiFetch<T, GenerateRoundErrorBody>(roundsUrl(tournamentId, opts), {
    method: "POST",
    ...(opts.commit ? { body: { ...opts.commit } } : {}),
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * POST `/rounds?preview=1` (plus the generation's own options): what the
 * next round(s) would be, nothing written. The body is the preview
 * (`RoundPreviewData`, round-preview-logic.ts); a refusal is part of it, so
 * a non-2xx here is the access guard or a broken request.
 */
export function previewRound(
  tournamentId: string,
  opts: GenerateRoundOptions = {},
  fetchImpl?: FetchImpl,
): Promise<ApiResult<RoundPreviewData>> {
  const url = roundsUrl(tournamentId, { ...opts, commit: undefined });
  return apiFetch<RoundPreviewData>(`${url}${url.includes("?") ? "&" : "?"}preview=1`, {
    method: "POST",
    fetchImpl,
  });
}

/**
 * POST a round made by hand (engine skipped): `/rounds?manual=1`, for all
 * seven types (docs/plans/arbiter-flexibility.md, Phase 2). `bracket` picks
 * the side of a double-elimination knockout; `acknowledge` the blocks the
 * arbiter accepted (an unfinished round, a finished schedule, …). The
 * success body is the round (individual pairings, or team matches).
 */
export function generateManualRound<T = RoundData>(
  tournamentId: string,
  fetchImpl?: FetchImpl,
  opts: { acknowledge?: readonly string[]; bracket?: "WINNER" | "LOSER" } = {},
): Promise<ApiResult<T, BlockErrorBody>> {
  const query = opts.bracket ? `manual=1&bracket=${opts.bracket}` : "manual=1";
  const acknowledge = opts.acknowledge ?? [];
  return apiFetch<T, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds?${query}`, {
    method: "POST",
    ...(acknowledge.length > 0 ? { body: { acknowledge: [...acknowledge] } } : {}),
    errorBody: "lenient",
    fetchImpl,
  });
}

/**
 * PATCH one game result. The individual view reads the updated round
 * (`parse: "json"`, the default); the knockout view refreshes the page instead
 * and never read the success body (`parse: "none"`).
 */
export function patchResult(
  tournamentId: string,
  roundNumber: number,
  pairingId: string,
  result: string,
  opts: { parse?: "json" | "none"; game?: number; acknowledge?: string[] } = {},
  fetchImpl?: FetchImpl,
): Promise<ApiResult<RoundData>> {
  return apiFetch<RoundData>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    method: "PATCH",
    body: { results: [{ pairingId, ...(opts.game === undefined ? {} : { game: opts.game }), result }], ...(opts.acknowledge?.length ? { acknowledge: opts.acknowledge } : {}) },
    parse: opts.parse ?? "json",
    errorBody: "strict",
    fetchImpl,
  });
}

/** PATCH `{ action: "reopen" }`: a COMPLETED round goes back to IN_PROGRESS. */
export function reopenRound<R = RoundData>(
  tournamentId: string,
  roundNumber: number,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<R>> {
  return apiFetch<R>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    method: "PATCH",
    body: { action: "reopen" },
    errorBody: "lenient",
    fetchImpl,
  });
}

/** POST the narrow colour correction of one game (break-glass re-send after FIDE_MODE_LOCKED). */
export function swapPairingColors(
  tournamentId: string,
  roundNumber: number,
  pairingId: string,
  breakGlass: boolean,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<RoundData>> {
  return apiFetch<RoundData>(
    `/api/tournaments/${tournamentId}/rounds/${roundNumber}/pairings/swap-colors`,
    {
      method: "POST",
      body: breakGlass
        ? { pairingIds: [pairingId], breakGlass: true }
        : { pairingIds: [pairingId] },
      errorBody: "lenient",
      fetchImpl,
    },
  );
}

/**
 * PATCH the board of one table (a knockout match moves with all its games).
 * A taken board: the two tables change places (`swapped`).
 */
export function moveBoard(
  tournamentId: string,
  roundNumber: number,
  pairingId: string,
  boardNumber: number,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ round: RoundData; swapped: boolean }>> {
  return apiFetch<{ round: RoundData; swapped: boolean }>(
    `/api/tournaments/${tournamentId}/rounds/${roundNumber}/pairings/board`,
    { method: "PATCH", body: { pairingId, boardNumber }, errorBody: "lenient", fetchImpl },
  );
}

/** What a round deletion removed: that round, or the whole round-robin / WAM schedule. */
export interface DeleteRoundBody {
  success?: boolean;
  scope?: "single" | "package";
}

/**
 * DELETE a round (or, for auto round-robin / WAM, the whole schedule). Bare
 * `{ method: "DELETE" }`; the break-glass re-send and accepted explained
 * blocks (`acknowledge`, e.g. DELETE_SCHEDULE_WITH_RESULTS) carry a JSON
 * body. The success body (`scope`) is read leniently; the error body
 * strictly.
 */
export function deleteRound(
  tournamentId: string,
  roundNumber: number,
  breakGlass = false,
  fetchImpl?: FetchImpl,
  acknowledge: string[] = [],
): Promise<ApiResult<DeleteRoundBody, BlockErrorBody>> {
  const body = {
    ...(breakGlass ? { breakGlass: true } : {}),
    ...(acknowledge.length > 0 ? { acknowledge } : {}),
  };
  return apiFetch<DeleteRoundBody, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/rounds/${roundNumber}`,
    Object.keys(body).length > 0
      ? { method: "DELETE", body, parse: "lenient", errorBody: "strict", fetchImpl }
      : { method: "DELETE", parse: "lenient", errorBody: "strict", fetchImpl },
  );
}

/**
 * The `deleteRound` way out of KO_RESULT_LATER_ROUND (follow-up F-A9): the
 * later round the block names is deleted so the earlier result can change. A
 * COMPLETED round is reopened first (a completed bracket round is not
 * deleted as it is). Answers the first failure, else the DELETE's answer.
 */
export async function deleteLaterRound(
  tournamentId: string,
  roundNumber: number,
  completed: boolean,
  breakGlass = false,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<DeleteRoundBody, BlockErrorBody>> {
  if (completed) {
    const reopened = await reopenRound(tournamentId, roundNumber, fetchImpl);
    if (!reopened.ok) return reopened as ApiResult<DeleteRoundBody, BlockErrorBody>;
  }
  return deleteRound(tournamentId, roundNumber, breakGlass, fetchImpl);
}

/**
 * PATCH the manual pairing editor's diff (break-glass re-send after
 * FIDE_MODE_LOCKED; `acknowledge`: the explained blocks accepted, e.g. a WAM
 * game across groups).
 */
export function patchPairings(
  tournamentId: string,
  roundNumber: number,
  { updates, deletions, additions }: PairingDiff,
  breakGlass: boolean,
  fetchImpl?: FetchImpl,
  acknowledge: readonly string[] = [],
): Promise<ApiResult<RoundData, BlockErrorBody>> {
  return apiFetch<RoundData, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}/pairings`, {
    method: "PATCH",
    body: {
      updates,
      deletions,
      additions,
      ...(breakGlass ? { breakGlass: true } : {}),
      ...(acknowledge.length > 0 ? { acknowledge: [...acknowledge] } : {}),
    },
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * PATCH …/team-pairings: the team pairing editor's save (additions, deletions,
 * updates of team matches; `acknowledge` e.g. TEAM_WITHDRAWN). The success
 * body is the round with its matches plus `warnings` (short rosters).
 */
export function patchTeamPairings<T>(
  tournamentId: string,
  roundNumber: number,
  body: TeamPairingsBody,
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<T, BlockErrorBody>> {
  return apiFetch<T, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}/team-pairings`, {
    method: "PATCH",
    body: acknowledge.length > 0 ? { ...body, acknowledge: [...acknowledge] } : body,
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * POST a fresh engine pairing of a PAIRED round. `acknowledge`: accepted
 * blocks (REGENERATE_HAND_MADE_ROUND — the round has pairings made by hand).
 */
export function regenerateRound(
  tournamentId: string,
  roundNumber: number,
  fetchImpl?: FetchImpl,
  acknowledge: readonly string[] = [],
): Promise<ApiResult<RoundData, BlockErrorBody>> {
  return apiFetch<RoundData, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}/regenerate`, {
    method: "POST",
    ...(acknowledge.length > 0 ? { body: { acknowledge: [...acknowledge] } } : {}),
    errorBody: "strict",
    fetchImpl,
  });
}

/**
 * "Rest automatisch paaren": regenerate with the hand-paired boards kept. The
 * success body is not read (the caller reloads the round with `getRound`).
 * A refusal may be an explained block (round 1 without ratings, F-A4).
 */
export function pairRemaining(
  tournamentId: string,
  roundNumber: number,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined, BlockErrorBody>> {
  return apiFetch<undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}/regenerate`, {
    method: "POST",
    body: { keepPaired: true },
    parse: "none",
    errorBody: "lenient",
    fetchImpl,
  });
}

/**
 * PUT the simultaneous round-robin host before round generation. The view
 * discards the response, so neither body is read.
 */
export function saveRrHostPlayer(
  tournamentId: string,
  rrHostPlayerId: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined>> {
  return apiFetch<undefined>(`/api/tournaments/${tournamentId}`, {
    method: "PUT",
    body: { rrHostPlayerId },
    parse: "none",
    errorBody: "skip",
    fetchImpl,
  });
}

/** Team view: PATCH one board result. A failure rolls back without reading the body. */
export function patchBoardResults<R>(
  tournamentId: string,
  roundNumber: number,
  boardPairingId: string,
  result: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<R>> {
  return apiFetch<R>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    method: "PATCH",
    body: {
      boardResults: [{ boardPairingId, result }],
    },
    // The error body is read: a refusal may be an explained block
    // (KO_RESULT_LATER_ROUND, F-A9); a non-JSON body is `{}`.
    errorBody: "lenient",
    fetchImpl,
  });
}

/**
 * Team view: PATCH board-order swaps. A failure rolls back; its body is read
 * so the view can explain it (a board with a result answers the
 * LINEUP_AFTER_RESULT block).
 */
export function patchBoardPlayers<R>(
  tournamentId: string,
  roundNumber: number,
  updates: { boardPairingId: string; whitePlayerId: string; blackPlayerId: string }[],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<R, BlockErrorBody>> {
  return apiFetch<R, BlockErrorBody>(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`, {
    method: "PATCH",
    body: { boardPlayerUpdates: updates },
    errorBody: "lenient",
    fetchImpl,
  });
}

/**
 * Knockout view: POST the arbiter's pick for one tied match. Success body not
 * read; a refusal may be an explained block (KO_RESULT_LATER_ROUND, F-B7).
 */
export function resolveTiedMatch(
  tournamentId: string,
  roundNumber: number,
  slotNumber: number,
  winnerId: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined, BlockErrorBody>> {
  const url = `/api/tournaments/${tournamentId}/rounds/${roundNumber}/resolve-tied-match`;
  return apiFetch<undefined, BlockErrorBody>(url, {
    method: "POST",
    body: { slotNumber, winnerId },
    parse: "none",
    errorBody: "lenient",
    fetchImpl,
  });
}

/** The games per match of one bracket round, or the sections of its matches (round `encounter`: of a Swiss encounter). 409 `KO_GAMES_CONFIRM`: results exist, ask first. */
export function putRoundGames(
  tournamentId: string,
  body: { round: string; games?: number; sections?: MatchSection[] | null; confirm?: boolean },
  fetchImpl?: FetchImpl,
): Promise<ApiResult<unknown>> {
  return apiFetch<unknown>(`/api/tournaments/${tournamentId}/knockout-games`, { method: "PUT", body, errorBody: "lenient", fetchImpl });
}

/** Pairings page of a double elimination before round 1: who starts in the upper bracket; null = by the seeding. */
export function putBracketStarts(tournamentId: string, upper: string[] | null, fetchImpl?: FetchImpl): Promise<ApiResult<undefined>> {
  return apiFetch<undefined>(`/api/tournaments/${tournamentId}/bracket-starts`, { method: "PUT", body: { upper }, parse: "none", errorBody: "lenient", fetchImpl });
}

/** Knockout view: a player's bid for Black entered by the arbiter, or both bids dropped. */
export function sendBid(
  tournamentId: string,
  body: { pairingId: string; playerId: string; seconds: number } | { pairingId: string; clear: true },
  fetchImpl?: FetchImpl,
): Promise<ApiResult<undefined>> {
  return apiFetch<undefined>(`/api/tournaments/${tournamentId}/armageddon-bids`, { method: "PUT", body, parse: "none", errorBody: "lenient", fetchImpl });
}

/** The statistics behind a player's name, on the dashboard or on a public page. */
export function loadPlayerCard(of: { tournamentId: string } | { publicSlug: string }, playerId: string, fetchImpl?: FetchImpl): Promise<ApiResult<{ card: PlayerCard }>> {
  const base = "publicSlug" in of ? `/api/public/tournaments/${encodeURIComponent(of.publicSlug)}` : `/api/tournaments/${of.tournamentId}`;
  return apiFetch<{ card: PlayerCard }>(`${base}/players/${playerId}/card`, { cache: "no-store", errorBody: "lenient", fetchImpl });
}
