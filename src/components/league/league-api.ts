/**
 * The requests of the team-league screens (docs/plans/team-leagues.md,
 * Phase 2): division settings, clubs and venues, a team's club, the season
 * rollover. Through `apiFetch` only.
 */
import { apiFetch, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { RolloverPlan } from "@/lib/league/rollover";
import type { RegulationPresetId } from "@/lib/league/regulation-presets";
import type { ClubVenueValues, LeagueClubValues, TeamClubValues, TeamPenaltyValues } from "@/lib/validations/league";

export interface DivisionPatch {
  leagueLevel?: number | null;
  promotionSlots?: number | null;
  relegationSlots?: number | null;
  parentDivisionId?: string | null;
  playoffDivisionId?: string | null;
}

/** The division fields of a tournament (a partial settings PUT). */
export function saveDivision(tournamentId: string, patch: DivisionPatch) {
  return apiFetch(`/api/tournaments/${tournamentId}`, { method: "PUT", body: patch, parse: "none" });
}

/** Add (`penaltyId` null) or change a team's point deduction (Phase 2b). */
export function saveTeamPenalty(tournamentId: string, penaltyId: string | null, body: TeamPenaltyValues) {
  return penaltyId
    ? apiFetch(`/api/tournaments/${tournamentId}/team-penalties/${penaltyId}`, { method: "PUT", body, parse: "none" })
    : apiFetch(`/api/tournaments/${tournamentId}/team-penalties`, { method: "POST", body, parse: "none" });
}

export function deleteTeamPenalty(tournamentId: string, penaltyId: string) {
  return apiFetch(`/api/tournaments/${tournamentId}/team-penalties/${penaltyId}`, { method: "DELETE", parse: "none" });
}

/**
 * Apply a league regulation preset to a division (Phase 2b). Rounds with
 * results and a bye reset answer explained blocks (review finding 15) the
 * director accepts: `acknowledge` resends with them.
 */
export function applyRegulationPreset(
  tournamentId: string,
  preset: RegulationPresetId,
  acknowledge: readonly string[] = [],
): Promise<ApiResult<undefined, BlockErrorBody>> {
  return apiFetch<undefined, BlockErrorBody>(`/api/tournaments/${tournamentId}/league-regulation`, {
    method: "POST",
    body: acknowledge.length > 0 ? { preset, acknowledge: [...acknowledge] } : { preset },
    parse: "none",
    errorBody: "lenient",
  });
}

export interface RolloverRequest {
  name: string;
  seasonLabel?: string;
  publicSlug?: string;
  relegationTargets?: Record<string, string>;
  /** Teams that waive their promotion place. */
  declinedPromotions?: string[];
  /** The team officials follow their team into the next season (Phase 5 review m22; absent = on). */
  carryOfficials?: boolean;
  /** League WTO port, phase 6: the clubs' squad lists follow as PENDING entries (absent = on). */
  carrySquads?: boolean;
  /** SVW WTO § 11 (4) S. 3: teams kept up by a reduction that waive staying. */
  declinedReprieves?: string[];
  /** SVW WTO § 11 (1), (2): division id → teams coming down from outside the season. */
  relegatedIn?: Record<string, number>;
  /** The director's final placements (null = does not enter). */
  placements?: { teamId: string; divisionId: string | null }[];
  /** Division id → tied teams in the decided order. */
  tieDecisions?: Record<string, string[]>;
}

export interface RolloverResponse {
  plan: RolloverPlan;
  season: { id: string; name: string; seasonLabel: string | null; nextSeasonId: string | null };
}

export function previewRollover(seasonId: string, body: RolloverRequest) {
  return apiFetch<RolloverResponse>(`/api/league/seasons/${seasonId}/rollover`, {
    method: "POST",
    body: { ...body, preview: true },
  });
}

export function applyRollover(seasonId: string, body: RolloverRequest) {
  return apiFetch<{ eventId: string; plan: RolloverPlan }, { error?: string; plan?: RolloverPlan }>(
    `/api/league/seasons/${seasonId}/rollover`,
    { method: "POST", body },
  );
}

/** Move a team to another division of the season (league WTO port, phase 6); a 409 carries an explained block. */
export function moveTeam(tournamentId: string, teamId: string, targetTournamentId: string) {
  return apiFetch<{ teamId: string; targetTournamentId: string; players: number }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/teams/${teamId}/move`,
    { method: "POST", body: { targetTournamentId }, errorBody: "lenient" },
  );
}

export function createClub(values: LeagueClubValues) {
  return apiFetch<{ id: string }>("/api/league/clubs", { method: "POST", body: values });
}

export function updateClub(id: string, values: LeagueClubValues) {
  return apiFetch(`/api/league/clubs/${id}`, { method: "PUT", body: values, parse: "none" });
}

export function deleteClub(id: string) {
  return apiFetch(`/api/league/clubs/${id}`, { method: "DELETE", parse: "none" });
}

export function addVenue(clubId: string, values: ClubVenueValues) {
  return apiFetch(`/api/league/clubs/${clubId}/venues`, { method: "POST", body: values, parse: "none" });
}

export function updateVenue(clubId: string, venueId: string, values: ClubVenueValues) {
  return apiFetch(`/api/league/clubs/${clubId}/venues/${venueId}`, { method: "PUT", body: values, parse: "none" });
}

export function deleteVenue(clubId: string, venueId: string) {
  return apiFetch(`/api/league/clubs/${clubId}/venues/${venueId}`, { method: "DELETE", parse: "none" });
}

export interface ClubOption {
  id: string;
  name: string;
  shortName: string | null;
  zps: string | null;
}

export function searchClubs(q: string, page = 1) {
  const params = new URLSearchParams({ page: String(page) });
  if (q.trim()) params.set("q", q.trim());
  return apiFetch<{ clubs: ClubOption[]; total: number; page: number; pageSize: number }>(
    `/api/league/clubs?${params.toString()}`,
  );
}

export function saveTeamClub(tournamentId: string, teamId: string, values: TeamClubValues, acks: string[] = []) {
  return apiFetch<{ id: string; leagueClubId: string | null; clubTeamNumber: number | null; club: ClubOption | null }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/teams/${teamId}/club`,
    { method: "PUT", body: acks.length > 0 ? { ...values, acknowledge: acks } : values },
  );
}
