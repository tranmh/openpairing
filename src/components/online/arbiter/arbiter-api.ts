// The requests of the arbiter's Online tab (docs/plans/online-play.md,
// "HTTP contract"). Base: /api/tournaments/[id]/online.

import { apiFetch, type ApiResult } from "@/lib/client/api-fetch";
import type { OnlineGameView, OnlineResult } from "@/lib/online/types";
import type { ChatMessage } from "../online-logic";
import type { ArbiterOverview } from "./arbiter-logic";

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

/** The PATCH body of one game (the server's `arbiterControlSchema`). */
export type ArbiterControlBody =
  | { action: "pause" }
  | { action: "resume" }
  | { action: "set-clocks"; whiteMs: number; blackMs: number }
  | { action: "adjudicate"; result: OnlineResult }
  | { action: "abort" }
  | { action: "restart" };

const base = (tournamentId: string) => `/api/tournaments/${encodeURIComponent(tournamentId)}/online`;
const gameBase = (tournamentId: string, gameId: string) => `${base(tournamentId)}/games/${encodeURIComponent(gameId)}`;

export const arbiterStreamUrl = (tournamentId: string) => `${base(tournamentId)}/stream`;
export const arbiterPgnUrl = (tournamentId: string, gameId: string) => `${gameBase(tournamentId, gameId)}/pgn`;

export function fetchOverview(tournamentId: string, fetchImpl?: FetchImpl): Promise<ApiResult<ArbiterOverview>> {
  return apiFetch<ArbiterOverview>(base(tournamentId), { cache: "no-store", fetchImpl });
}

export function startRound(
  tournamentId: string,
  roundNumber: number,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ started: number }>> {
  return apiFetch<{ started: number }>(`${base(tournamentId)}/rounds/${roundNumber}/start`, {
    method: "POST",
    body: {},
    fetchImpl,
  });
}

export function controlGame(
  tournamentId: string,
  gameId: string,
  control: ArbiterControlBody,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ game: OnlineGameView }>> {
  return apiFetch<{ game: OnlineGameView }>(gameBase(tournamentId, gameId), {
    method: "PATCH",
    body: control,
    fetchImpl,
  });
}

export function fetchArbiterChat(
  tournamentId: string,
  gameId: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ messages: ChatMessage[] }>> {
  return apiFetch<{ messages: ChatMessage[] }>(`${gameBase(tournamentId, gameId)}/chat`, {
    cache: "no-store",
    fetchImpl,
  });
}

export function sendArbiterChat(
  tournamentId: string,
  gameId: string,
  text: string,
  fetchImpl?: FetchImpl,
): Promise<ApiResult<{ message: ChatMessage }>> {
  return apiFetch<{ message: ChatMessage }>(`${gameBase(tournamentId, gameId)}/chat`, {
    method: "POST",
    body: { text },
    fetchImpl,
  });
}
