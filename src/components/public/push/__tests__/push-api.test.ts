import { describe, expect, it, vi } from "vitest";
import { fetchTargets, followsUrl, queryFollows, saveFollows, targetsUrl } from "../push-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const SUBSCRIPTION = { endpoint: "https://push.example/1", keys: { p256dh: "BPk", auth: "au" } };

describe("saveFollows", () => {
  it("PUTs subscription, locale and name-less targets", async () => {
    const fetchImpl = vi.fn(async () => json({ targets: [{ playerId: "p1", name: "Anna" }] }));
    const res = await saveFollows(
      "stadt-2027",
      { subscription: SUBSCRIPTION, locale: "de", targets: [{ playerId: "p1" }, { tournament: true }] },
      fetchImpl,
    );
    expect(fetchImpl).toHaveBeenCalledWith("/api/public/tournaments/stadt-2027/push/follows", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscription: SUBSCRIPTION,
        locale: "de",
        targets: [{ playerId: "p1" }, { tournament: true }],
      }),
    });
    expect(res).toEqual({ kind: "ok", targets: [{ playerId: "p1", name: "Anna" }] });
  });

  it("an empty set unfollows", async () => {
    const fetchImpl = vi.fn(async () => json({ targets: [] }));
    const res = await saveFollows("t1", { subscription: SUBSCRIPTION, locale: "en", targets: [] }, fetchImpl);
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body)).targets).toEqual([]);
    expect(res).toEqual({ kind: "ok", targets: [] });
  });

  it.each([
    [429, { error: "Too many requests" }, { kind: "rateLimited", error: "Too many requests" }],
    [404, { error: "Push off" }, { kind: "unavailable", error: "Push off" }],
    [
      400,
      { error: "At most 20", code: "follow.tooMany" },
      { kind: "invalid", error: "At most 20", code: "follow.tooMany" },
    ],
    [400, { error: "Validation failed", details: [] }, { kind: "invalid", error: "Validation failed", code: undefined }],
    [500, { error: "boom" }, { kind: "failed", status: 500, error: "boom" }],
  ])("maps %i to its own result kind", async (status, body, expected) => {
    const res = await saveFollows(
      "t1",
      { subscription: SUBSCRIPTION, locale: "de", targets: [] },
      vi.fn(async () => json(body, status)),
    );
    expect(res).toEqual(expected);
  });

  it("a non-JSON error body still maps (no error text)", async () => {
    const res = await saveFollows(
      "t1",
      { subscription: SUBSCRIPTION, locale: "de", targets: [] },
      vi.fn(async () => new Response("<html>", { status: 502 })),
    );
    expect(res).toEqual({ kind: "failed", status: 502, error: undefined });
  });

  it("encodes the slug", () => {
    expect(followsUrl("a b")).toBe("/api/public/tournaments/a%20b/push/follows");
  });
});

describe("queryFollows", () => {
  it("POSTs the endpoint to …/query (never in the URL)", async () => {
    const fetchImpl = vi.fn(async () => json({ targets: [{ tournament: true }] }));
    const res = await queryFollows("stadt", SUBSCRIPTION.endpoint, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/public/tournaments/stadt/push/follows/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: SUBSCRIPTION.endpoint }),
    });
    expect(res).toEqual({ kind: "ok", targets: [{ tournament: true }] });
  });

  it("maps 404 and 429 like the save", async () => {
    expect((await queryFollows("t", "e", vi.fn(async () => json({ error: "x" }, 404)))).kind).toBe("unavailable");
    expect((await queryFollows("t", "e", vi.fn(async () => json({ error: "x" }, 429)))).kind).toBe("rateLimited");
  });
});

describe("fetchTargets", () => {
  it("GETs …/push/targets (the dialog's name list, loaded on first open)", async () => {
    const body = {
      players: [{ id: "p1", name: "Anna", startingRank: 1, teamName: null }],
      teams: [{ id: "t1", name: "SK Altbach" }],
    };
    const fetchImpl = vi.fn(async () => json(body));
    const res = await fetchTargets("stadt 2027", fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toBe("/api/public/tournaments/stadt%202027/push/targets");
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(res).toEqual({ kind: "ok", ...body });
    expect(targetsUrl("a/b")).toBe("/api/public/tournaments/a%2Fb/push/targets");
  });

  it("a refusal or a non-JSON answer is a failure the dialog can retry", async () => {
    expect(await fetchTargets("t", vi.fn(async () => json({ error: "Push off" }, 404)))).toEqual({
      kind: "failed",
      status: 404,
    });
    expect(await fetchTargets("t", vi.fn(async () => new Response("<html>", { status: 502 })))).toEqual({
      kind: "failed",
      status: 502,
    });
  });

  it("a malformed body becomes empty lists, never a crash", async () => {
    expect(await fetchTargets("t", vi.fn(async () => json({})))).toEqual({ kind: "ok", players: [], teams: [] });
  });
});
