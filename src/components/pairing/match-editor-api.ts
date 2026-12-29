/**
 * Requests of the match editor (docs/plans/arbiter-flexibility.md, Phase 2):
 * who can be placed. Pinned by __tests__/match-editor-api.test.ts; `fetchImpl`
 * is the test seam (src/components/CLAUDE.md, "Client data access").
 */
import { apiFetch, type ApiFetchOptions } from "@/lib/client/api-fetch";

type FetchImpl = ApiFetchOptions["fetchImpl"];

/** Someone the editor can place: a team or a player. */
export interface MatchParticipant {
  id: string;
  name: string;
  /** Withdrawn (Team.active / Player.active false): offered, marked; the server explains it. */
  withdrawn: boolean;
}

/** The tournament's teams (GET …/teams), in starting order. A failed load is an empty list. */
export async function loadTeamParticipants(tournamentId: string, fetchImpl?: FetchImpl): Promise<MatchParticipant[]> {
  const res = await apiFetch<{ id: string; name: string; active?: boolean }[]>(
    `/api/tournaments/${tournamentId}/teams`,
    { errorBody: "skip", fetchImpl },
  );
  if (!res.ok) return [];
  return res.data.map((t) => ({ id: t.id, name: t.name, withdrawn: t.active === false }));
}

/** The tournament's players (GET …/players). A failed load is an empty list. */
export async function loadPlayerParticipants(tournamentId: string, fetchImpl?: FetchImpl): Promise<MatchParticipant[]> {
  const res = await apiFetch<{ id: string; name: string; active?: boolean; startingRank?: number }[]>(
    `/api/tournaments/${tournamentId}/players`,
    { errorBody: "skip", fetchImpl },
  );
  if (!res.ok) return [];
  return [...res.data]
    .sort((a, b) => (a.startingRank ?? 0) - (b.startingRank ?? 0))
    .map((p) => ({ id: p.id, name: p.name, withdrawn: p.active === false }));
}
