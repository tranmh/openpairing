import { apiFetch } from "@/lib/client/api-fetch";
import type { MyBiddingGame } from "@/lib/knockout/armageddon-bids";

const path = (slugOrId: string) => `/api/public/tournaments/${encodeURIComponent(slugOrId)}/armageddon`;

/** The Armageddon games the visitor may bid in. */
export const loadMyBids = (slugOrId: string) => apiFetch<{ games: MyBiddingGame[] }>(path(slugOrId));

export const sendMyBid = (slugOrId: string, bid: { pairingId: string; playerId: string; seconds: number }) =>
  apiFetch<{ games: MyBiddingGame[] }>(path(slugOrId), { method: "PUT", body: bid });
