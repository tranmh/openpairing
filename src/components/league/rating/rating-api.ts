/** The requests of a club's own rating (docs/plans/club-rating.md). Through `apiFetch`. */
import { apiFetch } from "@/lib/client/api-fetch";
import type { ClubRatingConfig } from "@/lib/club-rating/settings";
import type { ClubEventValues, ClubGameValues, ClubMemberValues } from "@/lib/validations/club-rating";

type Refusal = { error?: string; code?: string };
const seg = encodeURIComponent;
const club = (clubId: string) => `/api/league/clubs/${seg(clubId)}`;
const game = (clubId: string, gameId: string) => `${club(clubId)}/games/${seg(gameId)}`;
const member = (clubId: string, memberId: string) => `${club(clubId)}/members/${seg(memberId)}`;
const tournament = (clubId: string, tournamentId: string) => `${club(clubId)}/rating-tournaments/${seg(tournamentId)}`;
const send = <T = unknown>(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown) => apiFetch<T, Refusal>(url, { method, body });

export const saveRatingSettings = (clubId: string, body: ClubRatingConfig) => send(`${club(clubId)}/rating`, "PUT", body);

export const addGame = (clubId: string, body: ClubGameValues) => send(`${club(clubId)}/games`, "POST", body);
export type GameEdit = Pick<ClubGameValues, "mode" | "result" | "playedAt"> & { whiteMemberId: string; revision: number };
export const editGame = (clubId: string, gameId: string, body: GameEdit) => send(game(clubId, gameId), "PUT", body);
export const deleteGame = (clubId: string, gameId: string) => send(game(clubId, gameId), "DELETE");
export const decideGame = (clubId: string, gameId: string, body: { action: "confirm" | "dispute" | "reject"; revision: number; reason?: string }) =>
  send(`${game(clubId, gameId)}/decision`, "POST", body);

export const addMember = (clubId: string, body: ClubMemberValues) => send(`${club(clubId)}/members`, "POST", body);
export const saveMember = (clubId: string, memberId: string, body: ClubMemberValues) => send(member(clubId, memberId), "PUT", body);
export const removeMember = (clubId: string, memberId: string) => send(member(clubId, memberId), "DELETE");
export const inviteMember = (clubId: string, memberId: string) => send<{ url: string; expiresAt: string }>(`${member(clubId, memberId)}/invite`, "POST");
export const joinClub = (token: string) => send<{ clubId: string }>("/api/league/clubs/join", "POST", { token });

export const askToJoin = (clubId: string, message: string) => send(`${club(clubId)}/join-requests`, "POST", { message });
export const withdrawJoinRequest = (clubId: string) => send(`${club(clubId)}/join-requests`, "DELETE");
export const decideJoinRequest = (clubId: string, requestId: string, body: { action: "accept" | "decline"; memberId?: string | null }) =>
  send(`${club(clubId)}/join-requests/${seg(requestId)}/decision`, "POST", body);

export const createClubEvent = (clubId: string, body: ClubEventValues) => send<{ id: string; name: string }>(`${club(clubId)}/tournaments`, "POST", body);
export const addClubTournament = (clubId: string, tournamentId: string) => send(`${club(clubId)}/rating-tournaments`, "POST", { tournamentId });
export const setTournamentCounts = (clubId: string, tournamentId: string, countsForRating: boolean) => send(tournament(clubId, tournamentId), "PATCH", { countsForRating });
export const removeClubTournament = (clubId: string, tournamentId: string) => send(tournament(clubId, tournamentId), "DELETE");
export const assignPlayer = (clubId: string, tournamentId: string, body: { playerId: string; memberId?: string | null; auto?: true }) =>
  send(`${tournament(clubId, tournamentId)}/players`, "PUT", body);
