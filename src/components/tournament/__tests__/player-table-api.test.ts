import { describe, it, expect, vi } from "vitest";
import {
  assignPlayerSubgroup,
  autoAssignGroups,
  deleteAllPlayers,
  deletePlayer,
  fetchPlayers,
  fetchRatingLists,
  resetRatingSnapshot,
  setAllPlayersActive,
  setPlayerActive,
  setPlayerGroup,
  updateRatingsFromList,
} from "../player-table-api";

/**
 * Request pins for the players-page I/O (player-table-api.ts).
 *
 * Every expected request below was written from the inline `fetch(` call it
 * replaces in player-table.tsx BEFORE the split (quoted in each test), so these
 * tests are the proof that the URL, the method, the headers, the body and
 * their key order did not change. A request without options must still be a
 * ONE-argument call, as `fetch(url)` was.
 *
 * The response tests pin how each body is read (sweep guide:
 * docs/plans/client-api-fetch-sweep-guide.md): `strict` rethrows a non-JSON
 * error body as the unguarded `await res.json()` did, `lenient` turns it into
 * `{}` as `.catch(() => ({}))` did, `skip` / `none` never read it.
 */

const JSON_HEADERS = { "Content-Type": "application/json" };

type Body = unknown | "not-json";

function response(status: number, body: Body = {}): Response {
  const json = vi.fn(async () => {
    if (body === "not-json") throw new SyntaxError("Unexpected token < in JSON");
    return body;
  });
  return { ok: status >= 200 && status < 300, status, json } as unknown as Response;
}

function fetchReturning(res: Response) {
  return vi.fn(async (_input: string, _init?: RequestInit) => res);
}

/** The exact argument list, so a one-argument call and the init key order are pinned. */
function onlyCall(fetchImpl: ReturnType<typeof fetchReturning>) {
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  return fetchImpl.mock.calls[0];
}

function expectInit(args: unknown[], url: string, init: RequestInit) {
  expect(args).toHaveLength(2);
  expect(args[0]).toBe(url);
  expect(args[1]).toEqual(init);
  expect(Object.keys(args[1] as object)).toEqual(Object.keys(init));
  if (init.headers) {
    expect(Object.keys((args[1] as RequestInit).headers as object)).toEqual(Object.keys(init.headers));
  }
}

describe("fetchRatingLists", () => {
  // fetch("/api/rating-lists?nonEmpty=1").then((res) => res.ok ? res.json() : [])
  it("GETs the non-empty lists with a one-argument call", async () => {
    const lists = [{ id: "l1", type: "DSB", validityPeriod: null, importedAt: "2026-01-01" }];
    const f = fetchReturning(response(200, lists));
    const r = await fetchRatingLists({ fetchImpl: f });
    expect(onlyCall(f)).toEqual(["/api/rating-lists?nonEmpty=1"]);
    expect(r).toEqual({ ok: true, status: 200, data: lists });
  });

  it("does not read a failure body", async () => {
    const res = response(500, "not-json");
    const r = await fetchRatingLists({ fetchImpl: fetchReturning(res) });
    expect(r.ok).toBe(false);
    expect(res.json).not.toHaveBeenCalled();
  });

  it("rejects on a non-JSON success body (the chain's .catch swallowed it before)", async () => {
    await expect(fetchRatingLists({ fetchImpl: fetchReturning(response(200, "not-json")) })).rejects.toThrow(
      SyntaxError,
    );
  });
});

describe("fetchPlayers", () => {
  // fetch(`/api/tournaments/${tournamentId}/players`)
  it("GETs the players with a one-argument call", async () => {
    const players = [{ id: "p1" }];
    const f = fetchReturning(response(200, players));
    const r = await fetchPlayers("t1", { fetchImpl: f });
    expect(onlyCall(f)).toEqual(["/api/tournaments/t1/players"]);
    expect(r).toEqual({ ok: true, status: 200, data: players });
  });

  it("does not read a failure body and keeps the status (console.error reads it)", async () => {
    const res = response(403, "not-json");
    const r = await fetchPlayers("t1", { fetchImpl: fetchReturning(res) });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe("deletePlayer", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/${playerId}`, { method: "DELETE" })
  it("DELETEs the player", async () => {
    const res = response(200, { should: "not be read" });
    const f = fetchReturning(res);
    const r = await deletePlayer("t1", "p1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/p1", { method: "DELETE" });
    expect(r).toEqual({ ok: true, status: 200, data: undefined });
    expect(res.json).not.toHaveBeenCalled();
  });

  it("reads the error body strictly (err.error)", async () => {
    const r = await deletePlayer("t1", "p1", { fetchImpl: fetchReturning(response(409, { error: "hasGames" })) });
    expect(r).toMatchObject({ ok: false, status: 409, error: "hasGames" });
    await expect(
      deletePlayer("t1", "p1", { fetchImpl: fetchReturning(response(500, "not-json")) }),
    ).rejects.toThrow(SyntaxError);
  });
});

describe("setPlayerActive", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/${player.id}`, {
  //   method: "PATCH", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ active: newActive }) })
  it("PATCHes { active }", async () => {
    const f = fetchReturning(response(200));
    await setPlayerActive("t1", "p1", false, { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/p1", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ active: false }),
    });
  });

  it("sends the accepted blocks (PLAYER_ACTIVE_ELSEWHERE) only when there are any", async () => {
    const f = fetchReturning(response(200));
    await setPlayerActive("t1", "p1", true, { fetchImpl: f, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/p1", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ active: true, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] }),
    });
    const g = fetchReturning(response(200));
    await setPlayerActive("t1", "p1", true, { fetchImpl: g, acknowledge: [] });
    expectInit(onlyCall(g), "/api/tournaments/t1/players/p1", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ active: true }),
    });
  });

  it("the explained 409 arrives with its block", async () => {
    const block = { code: "PLAYER_ACTIVE_ELSEWHERE", reason: "r", consequence: "c", overridable: true, ack: "PLAYER_ACTIVE_ELSEWHERE", workarounds: [] };
    const r = await setPlayerActive("t1", "p1", true, {
      fetchImpl: fetchReturning(response(409, { error: "e", code: "PLAYER_ACTIVE_ELSEWHERE", block })),
    });
    expect(r).toMatchObject({ ok: false, status: 409, body: { block } });
  });

  it("reads the success body leniently (the reinstatement notice) and the error body strictly", async () => {
    const notice = { code: "REINSTATED_OPEN_ROUND", reason: "r", consequence: "", overridable: false, workarounds: [] };
    expect(
      await setPlayerActive("t1", "p1", true, { fetchImpl: fetchReturning(response(200, { id: "p1", notice })) }),
    ).toMatchObject({ ok: true, status: 200, data: { notice } });
    const ok = response(200, "not-json");
    expect(await setPlayerActive("t1", "p1", true, { fetchImpl: fetchReturning(ok) })).toEqual({
      ok: true,
      status: 200,
      data: {},
    });
    const r = await setPlayerActive("t1", "p1", true, { fetchImpl: fetchReturning(response(400, { error: "x" })) });
    expect(r).toMatchObject({ ok: false, error: "x" });
    await expect(
      setPlayerActive("t1", "p1", true, { fetchImpl: fetchReturning(response(500, "not-json")) }),
    ).rejects.toThrow(SyntaxError);
  });
});

describe("assignPlayerSubgroup", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/${player.id}`, {
  //   method: "PATCH", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ subgroupId }) })
  it("PATCHes { subgroupId }, including null", async () => {
    const f = fetchReturning(response(200));
    await assignPlayerSubgroup("t1", "p1", "sg1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/p1", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ subgroupId: "sg1" }),
    });
    const g = fetchReturning(response(200));
    await assignPlayerSubgroup("t1", "p1", null, { fetchImpl: g });
    expect((onlyCall(g)[1] as RequestInit).body).toBe('{"subgroupId":null}');
  });

  it("does not read the success body and reads the error body leniently", async () => {
    const ok = response(200, "not-json");
    await assignPlayerSubgroup("t1", "p1", null, { fetchImpl: fetchReturning(ok) });
    expect(ok.json).not.toHaveBeenCalled();
    const r = await assignPlayerSubgroup("t1", "p1", null, { fetchImpl: fetchReturning(response(500, "not-json")) });
    expect(r).toMatchObject({ ok: false, error: undefined, body: {} });
  });
});

describe("setPlayerGroup", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/${row.original.id}`, {
  //   method: "PATCH", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ group: newGroup }) })
  it("PATCHes { group }", async () => {
    const f = fetchReturning(response(200));
    await setPlayerGroup("t1", "p2", "B", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/p2", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ group: "B" }),
    });
  });

  it("reads neither body (the failure was silent)", async () => {
    const ok = response(200, "not-json");
    await setPlayerGroup("t1", "p2", "A", { fetchImpl: fetchReturning(ok) });
    expect(ok.json).not.toHaveBeenCalled();
    const bad = response(500, "not-json");
    expect(await setPlayerGroup("t1", "p2", "A", { fetchImpl: fetchReturning(bad) })).toMatchObject({ ok: false });
    expect(bad.json).not.toHaveBeenCalled();
  });
});

describe("setAllPlayersActive", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/bulk-active`, {
  //   method: "PATCH", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ active }) })
  it("PATCHes { active } to bulk-active and returns the count", async () => {
    const f = fetchReturning(response(200, { count: 7 }));
    const r = await setAllPlayersActive("t1", true, { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/bulk-active", {
      method: "PATCH",
      headers: JSON_HEADERS,
      body: JSON.stringify({ active: true }),
    });
    expect(r).toEqual({ ok: true, status: 200, data: { count: 7 } });
  });

  it("reads the error body leniently", async () => {
    const r = await setAllPlayersActive("t1", false, { fetchImpl: fetchReturning(response(500, "not-json")) });
    expect(r).toMatchObject({ ok: false, error: undefined, body: {} });
  });
});

describe("deleteAllPlayers", () => {
  // fetch(`/api/tournaments/${tournamentId}/players`, { method: "DELETE" })
  it("DELETEs the player list and returns the count", async () => {
    const f = fetchReturning(response(200, { count: 3 }));
    const r = await deleteAllPlayers("t1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players", { method: "DELETE" });
    expect(r).toEqual({ ok: true, status: 200, data: { count: 3 } });
  });

  it("reads the error body leniently", async () => {
    const r = await deleteAllPlayers("t1", { fetchImpl: fetchReturning(response(409, { error: "hasRounds" })) });
    expect(r).toMatchObject({ ok: false, status: 409, error: "hasRounds" });
    const s = await deleteAllPlayers("t1", { fetchImpl: fetchReturning(response(500, "not-json")) });
    expect(s).toMatchObject({ ok: false, body: {} });
  });
});

describe("resetRatingSnapshot", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/reset-rating-snapshot`, { method: "POST" })
  it("POSTs to reset-rating-snapshot without a body", async () => {
    const ok = response(200, "not-json");
    const f = fetchReturning(ok);
    const r = await resetRatingSnapshot("t1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/reset-rating-snapshot", { method: "POST" });
    expect(r).toEqual({ ok: true, status: 200, data: undefined });
    expect(ok.json).not.toHaveBeenCalled();
  });

  it("reads the error body leniently", async () => {
    const r = await resetRatingSnapshot("t1", { fetchImpl: fetchReturning(response(500, "not-json")) });
    expect(r).toMatchObject({ ok: false, error: undefined, body: {} });
  });
});

describe("updateRatingsFromList", () => {
  // fetch(`/api/tournaments/${tournamentId}/players/update-ratings`, {
  //   method: "POST", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ ratingListId }) })
  it("POSTs { ratingListId } and returns the breakdown", async () => {
    const data = { updated: 2, matched: 3, unmatched: 1, notFoundInList: 1, total: 4, unchanged: 1 };
    const f = fetchReturning(response(200, data));
    const r = await updateRatingsFromList("t1", "l1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1/players/update-ratings", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ ratingListId: "l1" }),
    });
    expect(r).toEqual({ ok: true, status: 200, data });
  });

  it("reads the error body strictly", async () => {
    const r = await updateRatingsFromList("t1", "l1", { fetchImpl: fetchReturning(response(404, { error: "nf" })) });
    expect(r).toMatchObject({ ok: false, error: "nf" });
    await expect(
      updateRatingsFromList("t1", "l1", { fetchImpl: fetchReturning(response(500, "not-json")) }),
    ).rejects.toThrow(SyntaxError);
  });
});

describe("autoAssignGroups", () => {
  // fetch(`/api/tournaments/${tournamentId}`, {
  //   method: "PUT", headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ action: "autoAssignGroups" }) })
  it("PUTs the autoAssignGroups action to the tournament", async () => {
    const f = fetchReturning(response(200));
    await autoAssignGroups("t1", { fetchImpl: f });
    expectInit(onlyCall(f), "/api/tournaments/t1", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ action: "autoAssignGroups" }),
    });
  });

  it("reads no success body (res.ok decides the reload); reads a refusal's body (the explained 409 block, decision 2026-12-13)", async () => {
    const ok = response(200, "not-json");
    expect(await autoAssignGroups("t1", { fetchImpl: fetchReturning(ok) })).toMatchObject({ ok: true });
    expect(ok.json).not.toHaveBeenCalled();
    const block = { error: "refused", code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND", block: { code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND" } };
    expect(await autoAssignGroups("t1", { fetchImpl: fetchReturning(response(409, block)) })).toMatchObject({
      ok: false,
      status: 409,
      error: "refused",
      body: block,
    });
    // A non-JSON failure: an empty body, no throw.
    expect(await autoAssignGroups("t1", { fetchImpl: fetchReturning(response(500, "not-json")) })).toMatchObject({ ok: false });
  });
});

describe("default fetch", () => {
  it("uses the global fetch when no fetchImpl is injected (one-argument GET)", async () => {
    const f = fetchReturning(response(200, []));
    vi.stubGlobal("fetch", f);
    try {
      await fetchPlayers("t9");
      expect(onlyCall(f)).toEqual(["/api/tournaments/t9/players"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
