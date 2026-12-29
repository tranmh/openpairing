/**
 * The requests of the league match facts (docs/plans/team-leagues.md,
 * Phase 3): fixtures, a match's facts, postponement requests, match days,
 * draw numbers, the season calendar. Through `apiFetch` only; the routes that
 * may answer an explained block take the acknowledgements to resend.
 */
import { apiFetch } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { FixtureJson, FixtureNotice } from "@/lib/league/fixtures";
import type { MatchFactsJson } from "@/lib/league/match-facts";
import type { PostponementAction } from "@/lib/league/postponement";
import type { SeasonCalendar } from "@/lib/league/calendar-load";
import type { MatchFactsPatch, SeasonCalendarPut } from "@/lib/validations/match-facts";

export interface VenueOption {
  id: string;
  clubId: string;
  clubName: string;
  number: number;
  name: string;
}

export interface DivisionFixtures {
  fixtures: FixtureJson[];
  notices: FixtureNotice[];
  venues: VenueOption[];
}

export function loadDivisionFixtures(tournamentId: string) {
  return apiFetch<DivisionFixtures>(`/api/tournaments/${tournamentId}/fixtures`);
}

export function patchMatchFacts(tournamentId: string, matchId: string, body: Omit<MatchFactsPatch, "acknowledge">, acks: string[]) {
  return apiFetch<{ id: string; postponed: boolean; facts: MatchFactsJson }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/team-matches/${matchId}`,
    { method: "PATCH", body: { ...body, acknowledge: acks } },
  );
}

export interface PostponementJson {
  id: string;
  teamPairingId: string;
  status: "REQUESTED" | "CONSENTED" | "DECLINED" | "APPROVED" | "REFUSED" | "WITHDRAWN" | "CLOSED";
  proposedAt: string;
  previousAt: string | null;
  reason: string | null;
  consentNote: string | null;
  decisionNote: string | null;
  blocksAccepted: string[];
  createdAt: string;
  requestedBy: { id: string; name: string | null } | null;
  consentBy: { id: string; name: string | null } | null;
  decidedBy: { id: string; name: string | null } | null;
}

export function loadPostponements(tournamentId: string, matchId: string) {
  return apiFetch<PostponementJson[]>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/postponements`);
}

export function requestPostponement(tournamentId: string, matchId: string, body: { proposedAt: string; reason: string | null }) {
  return apiFetch<{ request: PostponementJson; ruleBlocks: string[] }, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/team-matches/${matchId}/postponements`,
    { method: "POST", body },
  );
}

export function actOnPostponement(tournamentId: string, requestId: string, action: PostponementAction, note: string | null, acks: string[]) {
  return apiFetch<PostponementJson, BlockErrorBody>(`/api/tournaments/${tournamentId}/postponements/${requestId}`, {
    method: "PATCH",
    body: { action, note, acknowledge: acks },
  });
}

export interface DrawNumberTeam {
  id: string;
  name: string;
  startingRank: number;
  drawNumber: number | null;
  active: boolean;
}

export function loadDrawNumbers(tournamentId: string) {
  return apiFetch<{ size: number; teams: DrawNumberTeam[] }>(`/api/tournaments/${tournamentId}/draw-numbers`);
}

export function putDrawNumbers(
  tournamentId: string,
  body: { mode: "lot" } | { mode: "clear" } | { mode: "set"; drawNumbers: { teamId: string; drawNumber: number | null }[] },
) {
  return apiFetch<{ size: number; teams: DrawNumberTeam[] }>(`/api/tournaments/${tournamentId}/draw-numbers`, { method: "PUT", body });
}

export function loadSeasonCalendar(seasonId: string) {
  return apiFetch<SeasonCalendar>(`/api/league/seasons/${seasonId}/calendar`);
}

export function putSeasonCalendar(seasonId: string, body: SeasonCalendarPut) {
  return apiFetch<SeasonCalendar>(`/api/league/seasons/${seasonId}/calendar`, { method: "PUT", body });
}
