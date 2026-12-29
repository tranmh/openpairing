/**
 * The requests of the squad list editor (docs/plans/team-leagues.md,
 * Phase 4): a season's lists, an entry's creation / change / deletion, a
 * club's rank order, the season's squad settings and a team's participation
 * confirmation. Through `apiFetch`; the routes that may answer an explained
 * block take the acknowledgements to resend. Online only.
 */
import { apiFetch } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { SeasonSquadsJson } from "@/lib/league/squad-route";
import type { SquadListEntry } from "@/lib/league/lineup-entries";
import type { SquadEntryCreate, SquadEntryPatch, SquadSettings } from "@/lib/validations/lineup";

type F = (input: string, init?: RequestInit) => Promise<Response>;
const base = (seasonId: string) => `/api/league/seasons/${seasonId}`;

/** `clubId`: one club's list (a club admin's view, Phase 5: the only one it may read). */
export function loadSeasonSquads(seasonId: string, fetchImpl?: F, clubId?: string) {
  const q = clubId ? `?clubId=${encodeURIComponent(clubId)}` : "";
  return apiFetch<SeasonSquadsJson>(`${base(seasonId)}/squads${q}`, { cache: "no-store", fetchImpl });
}

export function createSquadEntry(seasonId: string, body: Omit<SquadEntryCreate, "acknowledge">, acks: string[], fetchImpl?: F) {
  return apiFetch<{ id: string }, BlockErrorBody>(`${base(seasonId)}/squads`, { method: "POST", body: { ...body, acknowledge: acks }, fetchImpl });
}

export function patchSquadEntry(seasonId: string, entryId: string, body: Omit<SquadEntryPatch, "acknowledge">, acks: string[], fetchImpl?: F) {
  return apiFetch<SquadListEntry, BlockErrorBody>(`${base(seasonId)}/squads/${entryId}`, {
    method: "PATCH",
    body: { ...body, acknowledge: acks },
    fetchImpl,
  });
}

/** A fielded entry answers SQUAD_ENTRY_FIELDED (class ii: no acknowledgement, end its validity instead). */
export function deleteSquadEntry(seasonId: string, entryId: string, fetchImpl?: F) {
  return apiFetch<undefined, BlockErrorBody>(`${base(seasonId)}/squads/${entryId}`, { method: "DELETE", parse: "none", fetchImpl });
}

export function reorderSquad(seasonId: string, leagueClubId: string, entryIds: string[], fetchImpl?: F) {
  return apiFetch<{ ok: true }>(`${base(seasonId)}/squads/order`, { method: "PUT", body: { leagueClubId, entryIds }, fetchImpl });
}

export function saveSquadSettings(seasonId: string, body: SquadSettings, fetchImpl?: F) {
  return apiFetch<SquadSettings>(`${base(seasonId)}/squad-settings`, { method: "PUT", body, fetchImpl });
}

export function confirmParticipation(tournamentId: string, teamId: string, confirmed: boolean, acks: string[], fetchImpl?: F) {
  return apiFetch<{ teamId: string; participationConfirmedAt: string | null }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/teams/${teamId}/participation`,
    { method: "PUT", body: { confirmed, acknowledge: acks }, fetchImpl },
  );
}
