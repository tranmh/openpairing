/**
 * Requests of late entry (docs/plans/arbiter-flexibility.md, Phase 4): what
 * adding a participant now means, the add itself with its missed rounds, and
 * the missed-rounds editor of an existing player or team. Pinned by
 * __tests__/late-entry-api.test.ts (URL, method, body); `fetchImpl` is the
 * test seam (src/components/CLAUDE.md, "Client data access"). Toasts stay at
 * the call site.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type {
  LateEntryAddResult,
  LateEntryInfo,
  MissedRound,
  MissedRoundChange,
  MissedRoundsState,
} from "./late-entry-logic";

type FetchImpl = ApiFetchOptions["fetchImpl"];
export type LateEntryEntity = "player" | "team";

/** GET what adding a player (or `entity: "team"` a team) now means. A failure shows no section: the body is skipped. */
export function getLateEntry(
  tournamentId: string,
  entity: LateEntryEntity = "player",
  { fetchImpl, signal }: { fetchImpl?: FetchImpl; signal?: AbortSignal } = {},
): Promise<ApiResult<LateEntryInfo>> {
  const query = entity === "team" ? "?entity=team" : "";
  return apiFetch<LateEntryInfo>(`/api/tournaments/${tournamentId}/late-entry${query}`, {
    errorBody: "skip",
    fetchImpl,
    signal,
  });
}

/**
 * The add body: the form values, plus `missedRounds` and `acknowledge` only
 * when there are any — before the start the request is exactly the form's.
 */
export function withLateEntry<T extends object>(
  data: T,
  missedRounds: readonly MissedRound[],
  acknowledge: readonly string[] = [],
): T & { missedRounds?: MissedRound[]; acknowledge?: string[] } {
  return {
    ...data,
    ...(missedRounds.length > 0 ? { missedRounds: [...missedRounds] } : {}),
    ...(acknowledge.length > 0 ? { acknowledge: [...acknowledge] } : {}),
  };
}

/** POST a player. A 409 may carry an explained block (FIDE mode); a non-JSON error body rejects. */
export function createPlayer(
  tournamentId: string,
  data: object,
  missedRounds: readonly MissedRound[],
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<LateEntryAddResult, BlockErrorBody>> {
  return apiFetch<LateEntryAddResult, BlockErrorBody>(`/api/tournaments/${tournamentId}/players`, {
    method: "POST",
    body: withLateEntry(data, missedRounds, acknowledge),
    errorBody: "strict",
    fetchImpl,
  });
}

/** POST a team (a team takes a zero-point bye or the tournament's bye). */
export function createTeam(
  tournamentId: string,
  data: object,
  missedRounds: readonly MissedRound[],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<LateEntryAddResult, BlockErrorBody>> {
  return apiFetch<LateEntryAddResult, BlockErrorBody>(`/api/tournaments/${tournamentId}/teams`, {
    method: "POST",
    body: withLateEntry(data, missedRounds),
    errorBody: "strict",
    fetchImpl,
  });
}

function missedRoundsUrl(tournamentId: string, entity: LateEntryEntity, entityId: string) {
  const collection = entity === "team" ? "teams" : "players";
  return `/api/tournaments/${tournamentId}/${collection}/${entityId}/missed-rounds`;
}

/** GET the completed rounds of an existing player / team with the bye stored there. */
export function getMissedRounds(
  tournamentId: string,
  entity: LateEntryEntity,
  entityId: string,
  { fetchImpl, signal }: { fetchImpl?: FetchImpl; signal?: AbortSignal } = {},
): Promise<ApiResult<MissedRoundsState>> {
  return apiFetch<MissedRoundsState>(missedRoundsUrl(tournamentId, entity, entityId), {
    errorBody: "skip",
    fetchImpl,
    signal,
  });
}

/** PUT the changed rounds (`result: null` removes a bye); acknowledgements only when given. */
export function putMissedRounds(
  tournamentId: string,
  entity: LateEntryEntity,
  entityId: string,
  changes: readonly MissedRoundChange[],
  acknowledge: readonly string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ missedRounds: unknown[] }, BlockErrorBody>> {
  return apiFetch<{ missedRounds: unknown[] }, BlockErrorBody>(missedRoundsUrl(tournamentId, entity, entityId), {
    method: "PUT",
    body: {
      missedRounds: [...changes],
      ...(acknowledge.length > 0 ? { acknowledge: [...acknowledge] } : {}),
    },
    errorBody: "lenient",
    fetchImpl,
  });
}
