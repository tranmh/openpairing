import { describe, it, expect, vi, afterEach } from "vitest";
import {
  deleteLaterRound,
  deleteRound,
  generateManualRound,
  generateRound,
  getRound,
  pairRemaining,
  patchBoardPlayers,
  patchBoardResults,
  patchPairings,
  patchTeamPairings,
  patchResult,
  previewRound,
  regenerateRound,
  reopenRound,
  resolveTiedMatch,
  saveRrHostPlayer,
  swapPairingColors,
} from "../round-api";

/**
 * Request pins for the pairing views' round I/O (docs/plans/
 * maintainability-refactoring.md, Issue 5 / E3A). Each `expected` init below
 * is the RequestInit the view passed to `fetch` BEFORE the extraction, copied
 * from the old inline call (pairings-view.tsx, team-pairings-view.tsx,
 * knockout-view.tsx), so a change in URL, method, header or body bytes fails
 * here. The views' handlers never run under the static DOM pins, so these are
 * the only automated proof that the requests did not change.
 */

const JSON_HEADERS = { "Content-Type": "application/json" };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function textResponse(status: number, body: string): Response {
  return new Response(body, { status });
}

/** A fetch mock answering every call with the given response. */
function mockFetch(res: Response) {
  return vi.fn(async (_input: string, _init?: RequestInit) => res);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getRound — GET /rounds/:n (round load, scores backfill, editor reload; team round load)", () => {
  it("calls fetch with the URL as its ONLY argument", async () => {
    const f = mockFetch(jsonResponse(200, { id: "r2", roundNumber: 2 }));
    await getRound("t1", 2, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/2"]);
  });

  it("returns the parsed round on success", async () => {
    const f = mockFetch(jsonResponse(200, { id: "r2", roundNumber: 2 }));
    const res = await getRound("t1", 2, f);
    expect(res).toEqual({ ok: true, status: 200, data: { id: "r2", roundNumber: 2 } });
  });

  it("does not read the error body (the views ignore a failed load)", async () => {
    const errRes = textResponse(404, "not json");
    const res = await getRound("t1", 9, mockFetch(errRes));
    expect(res.ok).toBe(false);
    expect(errRes.bodyUsed).toBe(false);
  });

  it("defaults to the global fetch, looked up per call", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    vi.stubGlobal("fetch", f);
    await getRound("t1", 1);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/1"]);
  });

  it("passes the round loader's abort signal as the only init option", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    const signal = new AbortController().signal;
    await getRound("t1", 2, f, signal);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/2", { signal }]);
  });
});

describe("generateRound — POST roundsUrl(…) (all three views)", () => {
  it("POSTs to /rounds without a query by default", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    await generateRound("t1", {}, f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds", { method: "POST" }]);
  });

  it("maps force and unratedLottery onto the query string", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    const g = mockFetch(jsonResponse(201, {}));
    await generateRound("t1", { force: true }, f);
    await generateRound("t1", { unratedLottery: true }, g);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds?force=1", { method: "POST" }]);
    expect(g.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds?unratedLottery=1",
      { method: "POST" },
    ]);
  });

  it("carries acknowledgements and the one-shot engine on the query string", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    await generateRound("t1", { acknowledge: ["ROUNDS_LIMIT_REACHED"], engine: "JAVAFO" }, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds?ack=ROUNDS_LIMIT_REACHED&engine=JAVAFO",
      { method: "POST" },
    ]);
  });

  it("hands the whole error body on (code, counts, details, tied matches)", async () => {
    const body = { error: "x", code: "NO_RATING_FOR_DISPLAY", count: 2, affectedNames: ["A"], details: ["d"] };
    const res = await generateRound("t1", {}, mockFetch(jsonResponse(400, body)));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.body).toEqual(body);
      expect(res.error).toBe("x");
    }
  });

  it("reads the error body strictly (a non-JSON error rethrows, as `await res.json()` did)", async () => {
    await expect(generateRound("t1", {}, mockFetch(textResponse(500, "<html>")))).rejects.toThrow();
  });

  it("commits a previewed round: the preview's hash and token in the JSON body, its options on the query", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    await generateRound(
      "t1",
      { acknowledge: ["ROUNDS_LIMIT_REACHED"], commit: { previewHash: "h", previewToken: "v1.p.m" } },
      f,
    );
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds?ack=ROUNDS_LIMIT_REACHED",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ previewHash: "h", previewToken: "v1.p.m" }) },
    ]);
  });
});

describe("previewRound — POST /rounds?preview=1 (all three views)", () => {
  it("POSTs the preview with the generation's options and no body", async () => {
    const f = mockFetch(jsonResponse(200, { preview: true }));
    const g = mockFetch(jsonResponse(200, { preview: true }));
    await previewRound("t1", {}, f);
    await previewRound("t1", { acknowledge: ["PARTICIPANTS_NOT_SORTED"], engine: "JAVAFO" }, g);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds?preview=1", { method: "POST" }]);
    expect(g.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds?ack=PARTICIPANTS_NOT_SORTED&engine=JAVAFO&preview=1",
      { method: "POST" },
    ]);
  });

  it("never sends a commit along (a preview writes nothing)", async () => {
    const f = mockFetch(jsonResponse(200, { preview: true }));
    await previewRound("t1", { commit: { previewHash: "h", previewToken: "t" } }, f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds?preview=1", { method: "POST" }]);
  });

  it("returns the preview", async () => {
    const res = await previewRound("t1", {}, mockFetch(jsonResponse(200, { preview: true, ready: false })));
    expect(res).toMatchObject({ ok: true, data: { preview: true, ready: false } });
  });
});

describe("generateManualRound — POST /rounds?manual=1", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    await generateManualRound("t1", f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds?manual=1", { method: "POST" }]);
  });

  it("reads the error body leniently (`.catch(() => ({}))`)", async () => {
    const res = await generateManualRound("t1", mockFetch(textResponse(500, "<html>")));
    expect(res).toEqual({ ok: false, status: 500, error: undefined, details: undefined, body: {} });
  });
});

describe("patchResult — PATCH /rounds/:n { results } (individual and knockout result entry)", () => {
  const expected = {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify({ results: [{ pairingId: "p1", result: "WHITE_WIN" }] }),
  };

  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchResult("t1", 3, "p1", "WHITE_WIN", {}, f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/3", expected]);
  });

  it("parses the updated round by default (individual view)", async () => {
    const res = await patchResult("t1", 3, "p1", "WHITE_WIN", {}, mockFetch(jsonResponse(200, { status: "IN_PROGRESS" })));
    expect(res).toEqual({ ok: true, status: 200, data: { status: "IN_PROGRESS" } });
  });

  it("leaves the success body unread with parse: none (knockout view)", async () => {
    const okRes = textResponse(200, "not json");
    const res = await patchResult("t1", 3, "p1", "WHITE_WIN", { parse: "none" }, mockFetch(okRes));
    expect(res).toEqual({ ok: true, status: 200, data: undefined });
    expect(okRes.bodyUsed).toBe(false);
  });

  it("reads the error body strictly", async () => {
    await expect(
      patchResult("t1", 3, "p1", "WHITE_WIN", {}, mockFetch(textResponse(500, "x"))),
    ).rejects.toThrow();
    const res = await patchResult("t1", 3, "p1", "WHITE_WIN", {}, mockFetch(jsonResponse(400, { error: "bad" })));
    expect(res.ok === false && res.error).toBe("bad");
  });
});

describe("reopenRound — PATCH /rounds/:n { action: reopen }", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await reopenRound("t1", 4, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/4",
      { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ action: "reopen" }) },
    ]);
  });

  it("reads the error body leniently", async () => {
    const res = await reopenRound("t1", 4, mockFetch(textResponse(500, "x")));
    expect(res.ok === false && res.body).toEqual({});
  });
});

describe("swapPairingColors — POST /rounds/:n/pairings/swap-colors", () => {
  it("sends the exact request without break-glass", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await swapPairingColors("t1", 2, "p7", false, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2/pairings/swap-colors",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ pairingIds: ["p7"] }) },
    ]);
  });

  it("re-sends with breakGlass: true after the FIDE confirmation", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await swapPairingColors("t1", 2, "p7", true, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2/pairings/swap-colors",
      {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ pairingIds: ["p7"], breakGlass: true }),
      },
    ]);
  });

  it("hands a FIDE_MODE_LOCKED body on and reads errors leniently", async () => {
    const locked = await swapPairingColors("t1", 2, "p7", false, mockFetch(jsonResponse(409, { code: "FIDE_MODE_LOCKED" })));
    expect(locked.ok === false && locked.body).toEqual({ code: "FIDE_MODE_LOCKED" });
    const garbled = await swapPairingColors("t1", 2, "p7", false, mockFetch(textResponse(500, "x")));
    expect(garbled.ok === false && garbled.body).toEqual({});
  });
});

describe("deleteRound — DELETE /rounds/:n (individual and team views)", () => {
  it("sends a bare DELETE without break-glass", async () => {
    const f = mockFetch(new Response(null, { status: 204 }));
    await deleteRound("t1", 5, false, f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/5", { method: "DELETE" }]);
  });

  it("re-sends the DELETE with a JSON breakGlass body after the FIDE confirmation", async () => {
    const f = mockFetch(new Response(null, { status: 204 }));
    await deleteRound("t1", 5, true, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/5",
      { method: "DELETE", headers: JSON_HEADERS, body: JSON.stringify({ breakGlass: true }) },
    ]);
  });

  it("reads the success body leniently: the deletion scope, {} for an empty body", async () => {
    const empty = await deleteRound("t1", 5, false, mockFetch(new Response(null, { status: 204 })));
    expect(empty).toEqual({ ok: true, status: 204, data: {} });
    const scoped = await deleteRound("t1", 5, false, mockFetch(jsonResponse(200, { success: true, scope: "single" })));
    expect(scoped.ok && scoped.data).toEqual({ success: true, scope: "single" });
  });

  it("carries the accepted explained blocks (acknowledge[]) in a JSON body", async () => {
    const f = mockFetch(new Response(null, { status: 204 }));
    await deleteRound("t1", 5, false, f, ["DELETE_SCHEDULE_WITH_RESULTS"]);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/5",
      {
        method: "DELETE",
        headers: JSON_HEADERS,
        body: JSON.stringify({ acknowledge: ["DELETE_SCHEDULE_WITH_RESULTS"] }),
      },
    ]);
  });

  it("reads the error body strictly", async () => {
    await expect(deleteRound("t1", 5, false, mockFetch(textResponse(500, "x")))).rejects.toThrow();
    const locked = await deleteRound("t1", 5, false, mockFetch(jsonResponse(409, { code: "FIDE_MODE_LOCKED" })));
    expect(locked.ok === false && locked.body).toEqual({ code: "FIDE_MODE_LOCKED" });
  });
});

describe("patchPairings — PATCH /rounds/:n/pairings (manual pairing editor save)", () => {
  const diff = {
    updates: [{ pairingId: "a", whitePlayerId: "w", blackPlayerId: "b", boardNumber: 1 }],
    deletions: ["d"],
    additions: [{ whitePlayerId: "x", blackPlayerId: null, boardNumber: 2 }],
  };

  it("sends the exact request without break-glass", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchPairings("t1", 1, diff, false, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/1/pairings",
      {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ updates: diff.updates, deletions: diff.deletions, additions: diff.additions }),
      },
    ]);
  });

  it("re-sends the same diff with breakGlass: true", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchPairings("t1", 1, diff, true, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/1/pairings",
      {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          updates: diff.updates,
          deletions: diff.deletions,
          additions: diff.additions,
          breakGlass: true,
        }),
      },
    ]);
  });

  it("reads the error body strictly", async () => {
    await expect(patchPairings("t1", 1, diff, false, mockFetch(textResponse(500, "x")))).rejects.toThrow();
  });
});

describe("regenerateRound — POST /rounds/:n/regenerate", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await regenerateRound("t1", 2, f);
    expect(f.mock.calls[0]).toStrictEqual(["/api/tournaments/t1/rounds/2/regenerate", { method: "POST" }]);
  });

  it("reads the error body strictly", async () => {
    await expect(regenerateRound("t1", 2, mockFetch(textResponse(500, "x")))).rejects.toThrow();
  });
});

describe("pairRemaining — POST /rounds/:n/regenerate { keepPaired: true }", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await pairRemaining("t1", 2, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2/regenerate",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ keepPaired: true }) },
    ]);
  });

  it("does not read the success body and reads errors leniently", async () => {
    const okRes = textResponse(200, "not json");
    expect(await pairRemaining("t1", 2, mockFetch(okRes))).toEqual({ ok: true, status: 200, data: undefined });
    expect(okRes.bodyUsed).toBe(false);
    const res = await pairRemaining("t1", 2, mockFetch(textResponse(500, "x")));
    expect(res.ok === false && res.body).toEqual({});
  });
});

describe("saveRrHostPlayer — PUT /tournaments/:id { rrHostPlayerId } (simultaneous RR, before generation)", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await saveRrHostPlayer("t1", "p3", f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1",
      { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ rrHostPlayerId: "p3" }) },
    ]);
  });

  it("reads neither body (the view discards the response)", async () => {
    const okRes = textResponse(200, "x");
    await saveRrHostPlayer("t1", "p3", mockFetch(okRes));
    expect(okRes.bodyUsed).toBe(false);
    const errRes = textResponse(500, "x");
    const res = await saveRrHostPlayer("t1", "p3", mockFetch(errRes));
    expect(res.ok).toBe(false);
    expect(errRes.bodyUsed).toBe(false);
  });
});

describe("patchBoardResults — PATCH /rounds/:n { boardResults } (team view)", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchBoardResults("t1", 2, "bp1", "DRAW", f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2",
      {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ boardResults: [{ boardPairingId: "bp1", result: "DRAW" }] }),
      },
    ]);
  });

  it("parses the updated round; reads an error body leniently (an explained block, F-A9)", async () => {
    const ok = await patchBoardResults("t1", 2, "bp1", "DRAW", mockFetch(jsonResponse(200, { status: "IN_PROGRESS" })));
    expect(ok).toEqual({ ok: true, status: 200, data: { status: "IN_PROGRESS" } });
    const blocked = await patchBoardResults("t1", 2, "bp1", "DRAW", mockFetch(jsonResponse(409, { error: "e", code: "KO_RESULT_LATER_ROUND", block: { code: "KO_RESULT_LATER_ROUND" } })));
    expect(blocked).toMatchObject({ ok: false, status: 409, body: { code: "KO_RESULT_LATER_ROUND", block: { code: "KO_RESULT_LATER_ROUND" } } });
    const text = await patchBoardResults("t1", 2, "bp1", "DRAW", mockFetch(textResponse(400, "x")));
    expect(text).toMatchObject({ ok: false, status: 400, body: {} });
  });
});

describe("patchBoardPlayers — PATCH /rounds/:n { boardPlayerUpdates } (team view)", () => {
  const updates = [
    { boardPairingId: "bp1", whitePlayerId: "w1", blackPlayerId: "b1" },
    { boardPairingId: "bp2", whitePlayerId: "w2", blackPlayerId: "b2" },
  ];

  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchBoardPlayers("t1", 2, updates, f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2",
      { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ boardPlayerUpdates: updates }) },
    ]);
  });

  it("reads the error body: a 409 LINEUP_AFTER_RESULT block reaches the view", async () => {
    const block = {
      code: "LINEUP_AFTER_RESULT",
      reason: "Board 1 already has a result.",
      consequence: null,
      overridable: false,
      ack: null,
      workarounds: [],
    };
    const res = await patchBoardPlayers("t1", 2, updates, mockFetch(jsonResponse(409, { error: "x", code: "LINEUP_AFTER_RESULT", block })));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body.block).toEqual(block);
  });

  it("a non-JSON error body is read leniently (no throw)", async () => {
    const res = await patchBoardPlayers("t1", 2, updates, mockFetch(textResponse(502, "bad gateway")));
    expect(res).toMatchObject({ ok: false, status: 502 });
  });
});

describe("resolveTiedMatch — POST /rounds/:n/resolve-tied-match (knockout view)", () => {
  it("sends the exact request", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await resolveTiedMatch("t1", 3, 4, "p9", f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/3/resolve-tied-match",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ slotNumber: 4, winnerId: "p9" }) },
    ]);
  });

  it("does not read the success body and reads errors leniently", async () => {
    const okRes = textResponse(200, "x");
    await resolveTiedMatch("t1", 3, 4, "p9", mockFetch(okRes));
    expect(okRes.bodyUsed).toBe(false);
    const res = await resolveTiedMatch("t1", 3, 4, "p9", mockFetch(textResponse(500, "x")));
    expect(res.ok === false && res.body).toEqual({});
  });
});

/** Phase 2 of docs/plans/arbiter-flexibility.md: rounds made by hand and their editors. */
describe("rounds made by hand — requests", () => {
  it("generateManualRound: bracket side in the query, accepted blocks in the body", async () => {
    const f = mockFetch(jsonResponse(201, {}));
    await generateManualRound("t1", f, { bracket: "LOSER", acknowledge: ["PREVIOUS_ROUND_INCOMPLETE"] });
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds?manual=1&bracket=LOSER",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ acknowledge: ["PREVIOUS_ROUND_INCOMPLETE"] }) },
    ]);
  });

  it("generateManualRound answers a block body (409) for the dialog", async () => {
    const block = { code: "SCHEDULE_ALREADY_GENERATED", reason: "r", workarounds: [] };
    const res = await generateManualRound("t1", mockFetch(jsonResponse(409, { error: "x", code: "SCHEDULE_ALREADY_GENERATED", block })));
    expect(res).toMatchObject({ ok: false, status: 409, body: { block } });
  });

  it("patchPairings carries accepted blocks", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await patchPairings("t1", 3, { updates: [], deletions: [], additions: [] }, false, f, ["WAM_CROSS_GROUP_GAME"]);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/3/pairings",
      {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ updates: [], deletions: [], additions: [], acknowledge: ["WAM_CROSS_GROUP_GAME"] }),
      },
    ]);
  });

  it("regenerateRound carries accepted blocks", async () => {
    const f = mockFetch(jsonResponse(200, {}));
    await regenerateRound("t1", 2, f, ["REGENERATE_HAND_MADE_ROUND"]);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/2/regenerate",
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ acknowledge: ["REGENERATE_HAND_MADE_ROUND"] }) },
    ]);
  });

  it("patchTeamPairings sends the team editor's diff", async () => {
    const f = mockFetch(jsonResponse(200, { warnings: [] }));
    const body = { additions: [{ homeTeamId: "A", awayTeamId: null, position: 1 }], deletions: ["x"], updates: [] };
    await patchTeamPairings("t1", 4, body, ["TEAM_WITHDRAWN"], f);
    expect(f.mock.calls[0]).toStrictEqual([
      "/api/tournaments/t1/rounds/4/team-pairings",
      { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ ...body, acknowledge: ["TEAM_WITHDRAWN"] }) },
    ]);
  });
});

describe("deleteLaterRound — the deleteRound way out of KO_RESULT_LATER_ROUND (F-A9)", () => {
  /** A fetch mock answering the calls in order. */
  function sequence(...responses: Response[]) {
    const queue = [...responses];
    return vi.fn(async (_input: string, _init?: RequestInit) => queue.shift()!);
  }

  it("a round not completed: one DELETE", async () => {
    const f = sequence(jsonResponse(200, { scope: "single" }));
    const res = await deleteLaterRound("t1", 3, false, false, f);
    expect(res).toMatchObject({ ok: true, data: { scope: "single" } });
    expect(f.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([["/api/tournaments/t1/rounds/3", "DELETE"]]);
  });

  it("a completed round: reopened first, then deleted", async () => {
    const f = sequence(jsonResponse(200, { roundNumber: 3, status: "IN_PROGRESS" }), jsonResponse(200, { scope: "single" }));
    const res = await deleteLaterRound("t1", 3, true, false, f);
    expect(res.ok).toBe(true);
    expect(f.mock.calls.map(([url, init]) => [url, init?.method, init?.body ?? null])).toEqual([
      ["/api/tournaments/t1/rounds/3", "PATCH", JSON.stringify({ action: "reopen" })],
      ["/api/tournaments/t1/rounds/3", "DELETE", null],
    ]);
  });

  it("review F7: the break-glass resend sends breakGlass with the DELETE", async () => {
    const f = sequence(jsonResponse(200, { scope: "single" }));
    await deleteLaterRound("t1", 3, false, true, f);
    expect(f.mock.calls.map(([url, init]) => [url, init?.method, init?.body ?? null])).toEqual([
      ["/api/tournaments/t1/rounds/3", "DELETE", JSON.stringify({ breakGlass: true })],
    ]);
  });

  it("a failed reopen is answered, nothing deleted", async () => {
    const f = sequence(jsonResponse(403, { error: "no" }));
    const res = await deleteLaterRound("t1", 3, true, false, f);
    expect(res).toMatchObject({ ok: false, status: 403, body: { error: "no" } });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
