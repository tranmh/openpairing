/**
 * The requests of the captain and club accounts (docs/plans/team-leagues.md,
 * Phase 5): a team official's match (lineup, report, postponements), the
 * officials of a team / club and their invitations, an invitation's
 * acceptance, and the director's match report. Through `apiFetch`.
 */
import type { SanctionOption } from "@/lib/league/sanctions";
import type { OfficialFindingJson } from "@/lib/league/lineup-findings";
import { apiFetch } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { CaptainMatchView } from "@/lib/league/captain-view";
import type { ReportTrailEntry, reportJson } from "@/lib/league/match-report-apply";
import type { CaptainReportBody, DirectorReportBody } from "@/lib/validations/match-report";

type F = (input: string, init?: RequestInit) => Promise<Response>;
const team = (teamId: string) => `/api/league/teams/${encodeURIComponent(teamId)}`;
const match = (teamId: string, matchId: string) => `${team(teamId)}/matches/${encodeURIComponent(matchId)}`;

export function submitCaptainLineup(teamId: string, matchId: string, entries: { board: number; squadEntryId?: string; playerId?: string }[], fetchImpl?: F) {
  return apiFetch<{ boardsBuilt: boolean; openBlocks: string[]; findings?: { rule: string; board: number | null }[] }, BlockErrorBody>(`${match(teamId, matchId)}/lineup`, {
    method: "PUT",
    body: { entries },
    fetchImpl,
  });
}

export function sendCaptainReport(teamId: string, matchId: string, body: CaptainReportBody, fetchImpl?: F) {
  return apiFetch<{ status: string; late: boolean; score: string }, BlockErrorBody & { code?: string }>(`${match(teamId, matchId)}/report`, {
    method: "POST",
    body,
    fetchImpl,
  });
}

export function requestCaptainPostponement(teamId: string, matchId: string, body: { proposedAt: string; reason?: string }, fetchImpl?: F) {
  return apiFetch<unknown, BlockErrorBody>(`${match(teamId, matchId)}/postponements`, { method: "POST", body, fetchImpl });
}

export function answerCaptainPostponement(
  teamId: string,
  matchId: string,
  requestId: string,
  body: { action: "consent" | "decline" | "withdraw"; note?: string },
  fetchImpl?: F,
) {
  return apiFetch<unknown, BlockErrorBody>(`${match(teamId, matchId)}/postponements/${encodeURIComponent(requestId)}`, { method: "PATCH", body, fetchImpl });
}

export interface OfficialsJson {
  officials: { id: string; role: string; userId: string | null; name: string; email: string | null; since: string }[];
  invites: { id: string; email: string; role: string | null; createdAt: string; expiresAt: string }[];
  suggestedEmail?: string | null;
  canManage?: boolean;
}

/** The officials of a team (`kind: team`) or the admins of a club (`kind: club`). */
export function officialsBase(target: { kind: "team"; teamId: string } | { kind: "club"; clubId: string }): string {
  return target.kind === "team" ? `${team(target.teamId)}/officials` : `/api/league/clubs/${encodeURIComponent(target.clubId)}/officials`;
}

export function loadOfficials(base: string, fetchImpl?: F) {
  return apiFetch<OfficialsJson>(base, { cache: "no-store", fetchImpl });
}

export function inviteOfficial(base: string, body: { email: string; role: string }, fetchImpl?: F) {
  return apiFetch<{ id: string; expiresAt: string }, { error?: string; code?: string }>(base, { method: "POST", body, fetchImpl });
}

export function removeOfficial(base: string, officialId: string, fetchImpl?: F) {
  return apiFetch<{ ok: true }>(`${base}/${encodeURIComponent(officialId)}`, { method: "DELETE", fetchImpl });
}

export function revokeInvite(base: string, inviteId: string, fetchImpl?: F) {
  return apiFetch<{ ok: true }>(`${base}/invites/${encodeURIComponent(inviteId)}`, { method: "DELETE", fetchImpl });
}

export function acceptInvite(body: { token: string; account?: { name: string; email: string; password: string } }, fetchImpl?: F) {
  return apiFetch<{ ok: true; created: boolean }, { error?: string; code?: string; invited?: string; account?: string }>("/api/league/invites/accept", { method: "POST", body, fetchImpl });
}

export interface DirectorReportJson {
  report: ReturnType<typeof reportJson>;
  boards: { id: string; boardNumber: number; result: string; officialResult: string | null }[];
  disputes: CaptainMatchView["disputes"];
  trail: ReportTrailEntry[];
  /** League WTO port, phase 4: the report mode and the lineups' findings. */
  mode?: "DIRECT" | "CONFIRM" | "DIRECTOR";
  findings?: { home: OfficialFindingJson[]; away: OfficialFindingJson[] };
  /** The director's one-click sanctions per side (§ 15 (4) Satz 1 / § 15 (3) Satz 3). */
  sanctions?: { home: SanctionOption | null; away: SanctionOption | null };
}

export function loadDirectorReport(tournamentId: string, matchId: string, fetchImpl?: F) {
  return apiFetch<DirectorReportJson>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/report`, { cache: "no-store", fetchImpl });
}

export function sendDirectorReport(tournamentId: string, matchId: string, body: DirectorReportBody, fetchImpl?: F) {
  return apiFetch<{ status: string; score: string }, BlockErrorBody & { code?: string }>(`/api/tournaments/${tournamentId}/team-matches/${matchId}/report`, {
    method: "POST",
    body,
    fetchImpl,
  });
}

/** The team's participation confirmation by its captain / deputy (league WTO port, phase 3). */
export function confirmTeamParticipation(teamId: string, confirmed: boolean, fetchImpl?: F) {
  return apiFetch<{ teamId: string; participationConfirmedAt: string | null }, BlockErrorBody>(`${team(teamId)}/participation`, {
    method: "PUT",
    body: { confirmed },
    fetchImpl,
  });
}
