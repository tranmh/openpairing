// The requests of the player's online game (docs/plans/online-play.md,
// "HTTP contract"). Base: /api/public/tournaments/[slugOrId]/online.

import { apiFetch, type ApiResult } from "@/lib/client/api-fetch";
import type { OnlineGameView, OnlineResult, OnlineStatus, Seat } from "@/lib/online/types";
import type { ChatMessage } from "./online-logic";

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export type PlayerActionName = "resign" | "offer-draw" | "accept-draw" | "decline-draw";

export interface GameResponse {
  game: OnlineGameView;
  seat: Seat | null;
  chatEnabled: boolean;
}

export interface MyOnlineGame {
  id: string;
  roundNumber: number;
  boardNumber: number;
  white: string;
  black: string;
  status: OnlineStatus;
  result: OnlineResult | null;
  seat: Seat;
}

const base = (slugOrId: string) => `/api/public/tournaments/${encodeURIComponent(slugOrId)}/online`;
const gameBase = (slugOrId: string, gameId: string) => `${base(slugOrId)}/games/${encodeURIComponent(gameId)}`;

export const streamUrl = (slugOrId: string, gameId: string) => `${gameBase(slugOrId, gameId)}/stream`;
export const pgnUrl = (slugOrId: string, gameId: string) => `${gameBase(slugOrId, gameId)}/pgn`;
export const playPageUrl = (slugOrId: string, gameId: string) =>
  `/public/tournaments/${encodeURIComponent(slugOrId)}/play/${encodeURIComponent(gameId)}`;

export function fetchGame(slugOrId: string, gameId: string, fetchImpl?: FetchImpl): Promise<ApiResult<GameResponse>> {
  return apiFetch<GameResponse>(gameBase(slugOrId, gameId), { cache: "no-store", fetchImpl });
}

export function sendMove(
  slugOrId: string,
  gameId: string,
  uci: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ game: OnlineGameView }>> {
  return apiFetch<{ game: OnlineGameView }>(`${gameBase(slugOrId, gameId)}/move`, {
    method: "POST",
    body: { uci },
    fetchImpl,
  });
}

export function sendAction(
  slugOrId: string,
  gameId: string,
  action: PlayerActionName,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ game: OnlineGameView }>> {
  return apiFetch<{ game: OnlineGameView }>(`${gameBase(slugOrId, gameId)}/action`, {
    method: "POST",
    body: { action },
    fetchImpl,
  });
}

export function fetchChat(slugOrId: string, gameId: string, fetchImpl?: FetchImpl): Promise<ApiResult<{ messages: ChatMessage[] }>> {
  return apiFetch<{ messages: ChatMessage[] }>(`${gameBase(slugOrId, gameId)}/chat`, { cache: "no-store", fetchImpl });
}

export function sendChat(
  slugOrId: string,
  gameId: string,
  text: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ message: ChatMessage }>> {
  return apiFetch<{ message: ChatMessage }>(`${gameBase(slugOrId, gameId)}/chat`, {
    method: "POST",
    body: { text },
    fetchImpl,
  });
}

export function fetchMyGames(slugOrId: string, fetchImpl?: FetchImpl): Promise<ApiResult<{ games: MyOnlineGame[] }>> {
  return apiFetch<{ games: MyOnlineGame[] }>(`${base(slugOrId)}/mine`, { cache: "no-store", errorBody: "skip", fetchImpl });
}
