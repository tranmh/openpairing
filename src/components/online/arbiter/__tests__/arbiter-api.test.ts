import { describe, expect, it, vi } from "vitest";
import {
  arbiterPgnUrl,
  arbiterStreamUrl,
  controlGame,
  fetchArbiterChat,
  fetchOverview,
  sendArbiterChat,
  startRound,
  type ArbiterControlBody,
} from "../arbiter-api";

function recorder(status = 200, body: unknown = {}) {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const call = (i = 0) => {
    const [url, init] = fetchImpl.mock.calls[i] as unknown as [string, RequestInit | undefined];
    return { url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined };
  };
  return { fetchImpl, call };
}

const BASE = "/api/tournaments/t1/online";

describe("arbiter-api", () => {
  it("reads the overview and a game's chat", async () => {
    const r = recorder();
    await fetchOverview("t1", r.fetchImpl);
    await fetchArbiterChat("t1", "g1", r.fetchImpl);
    expect(r.call(0)).toEqual({ url: BASE, method: "GET", body: undefined });
    expect(r.call(1)).toEqual({ url: `${BASE}/games/g1/chat`, method: "GET", body: undefined });
  });

  it("starts a round with an empty body", async () => {
    const r = recorder(200, { started: 4 });
    const res = await startRound("t1", 3, r.fetchImpl);
    expect(r.call()).toEqual({ url: `${BASE}/rounds/3/start`, method: "POST", body: {} });
    expect(res).toMatchObject({ ok: true, data: { started: 4 } });
  });

  it("sends every control as the PATCH body", async () => {
    const bodies: ArbiterControlBody[] = [
      { action: "pause" },
      { action: "resume" },
      { action: "set-clocks", whiteMs: 60_000, blackMs: 90_000 },
      { action: "adjudicate", result: "DRAW" },
      { action: "abort" },
      { action: "restart" },
    ];
    const r = recorder();
    for (const body of bodies) await controlGame("t1", "g1", body, r.fetchImpl);
    bodies.forEach((body, i) => expect(r.call(i)).toEqual({ url: `${BASE}/games/g1`, method: "PATCH", body }));
  });

  it("returns the server's refusal", async () => {
    const r = recorder(409, { error: "Partie ist vorbei", code: "GAME_OVER" });
    const res = await controlGame("t1", "g1", { action: "pause" }, r.fetchImpl);
    expect(res).toMatchObject({ ok: false, status: 409, error: "Partie ist vorbei" });
  });

  it("posts a chat message", async () => {
    const r = recorder();
    await sendArbiterChat("t1", "g1", "Bitte ruhig bleiben", r.fetchImpl);
    expect(r.call()).toEqual({ url: `${BASE}/games/g1/chat`, method: "POST", body: { text: "Bitte ruhig bleiben" } });
  });

  it("builds the stream and PGN URLs, ids encoded", () => {
    expect(arbiterStreamUrl("t1")).toBe(`${BASE}/stream`);
    expect(arbiterPgnUrl("t1", "g/1")).toBe(`${BASE}/games/g%2F1/pgn`);
  });
});
