import { describe, expect, it, vi } from "vitest";
import {
  fetchChat,
  fetchGame,
  fetchMyGames,
  pgnUrl,
  playPageUrl,
  sendAction,
  sendChat,
  sendMove,
  streamUrl,
} from "../online-api";

function recorder() {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
  const call = (i = 0) => {
    const [url, init] = fetchImpl.mock.calls[i] as unknown as [string, RequestInit | undefined];
    return { url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
  };
  return { fetchImpl, call };
}

const BASE = "/api/public/tournaments/open-2026/online";

describe("online-api", () => {
  it("reads the game, the chat and the visitor's games", async () => {
    const r = recorder();
    await fetchGame("open-2026", "g1", r.fetchImpl);
    await fetchChat("open-2026", "g1", r.fetchImpl);
    await fetchMyGames("open-2026", r.fetchImpl);
    expect(r.call(0)).toEqual({ url: `${BASE}/games/g1`, method: "GET", body: undefined });
    expect(r.call(1)).toEqual({ url: `${BASE}/games/g1/chat`, method: "GET", body: undefined });
    expect(r.call(2)).toEqual({ url: `${BASE}/mine`, method: "GET", body: undefined });
  });

  it("posts a move, an action and a chat message", async () => {
    const r = recorder();
    await sendMove("open-2026", "g1", "e2e4", r.fetchImpl);
    await sendAction("open-2026", "g1", "offer-draw", r.fetchImpl);
    await sendChat("open-2026", "g1", "Viel Glück", r.fetchImpl);
    expect(r.call(0)).toEqual({ url: `${BASE}/games/g1/move`, method: "POST", body: { uci: "e2e4" } });
    expect(r.call(1)).toEqual({ url: `${BASE}/games/g1/action`, method: "POST", body: { action: "offer-draw" } });
    expect(r.call(2)).toEqual({ url: `${BASE}/games/g1/chat`, method: "POST", body: { text: "Viel Glück" } });
  });

  it("builds the stream, PGN and page URLs", () => {
    expect(streamUrl("open-2026", "g1")).toBe(`${BASE}/games/g1/stream`);
    expect(pgnUrl("open-2026", "g1")).toBe(`${BASE}/games/g1/pgn`);
    expect(playPageUrl("open-2026", "g1")).toBe("/public/tournaments/open-2026/play/g1");
  });
});
