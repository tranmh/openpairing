/**
 * The requests of the lineup dialog (docs/plans/team-leagues.md, Phase 4):
 * a match's lineups, a side's submission (with the acknowledgements of the
 * explained blocks accepted so far) and its withdrawal. Through `apiFetch`.
 */
import { apiFetch } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { MatchLineupsJson } from "@/lib/league/lineup-route";
import type { LineupSideKey } from "@/lib/league/lineup-rules";

type F = (input: string, init?: RequestInit) => Promise<Response>;

export function loadLineups(tournamentId: string, matchId: string, fetchImpl?: F) {
  return apiFetch<MatchLineupsJson>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/lineups`, { cache: "no-store", fetchImpl });
}

export function submitLineup(
  tournamentId: string,
  matchId: string,
  side: LineupSideKey,
  entries: { board: number; squadEntryId?: string; playerId?: string }[],
  acks: string[],
  fetchImpl?: F,
) {
  return apiFetch<MatchLineupsJson, BlockErrorBody>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/lineups/${side}`, {
    method: "PUT",
    body: { entries, acknowledge: acks },
    fetchImpl,
  });
}

export function withdrawLineup(tournamentId: string, matchId: string, side: LineupSideKey, fetchImpl?: F) {
  return apiFetch<MatchLineupsJson, BlockErrorBody>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/lineups/${side}`, {
    method: "DELETE",
    fetchImpl,
  });
}
