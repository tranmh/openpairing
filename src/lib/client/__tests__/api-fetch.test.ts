import { describe, it, expect, expectTypeOf, vi, afterEach } from "vitest";
import { apiFetch, type ApiErrorBody, type ApiResult } from "../api-fetch";

/**
 * apiFetch must reproduce, byte for byte, what the raw `fetch(` call sites in
 * src/components and the client files of src/app send today, and every way
 * they read the response (docs/plans/client-api-fetch-sweep-guide.md has the
 * call-site survey). The stubbed responses carry ONLY `ok`, `status` and
 * `json` — the helper must not touch headers, text() or anything else, just
 * like the call sites (some existing unit-test mocks have nothing more).
 */

type JsonFn = () => Promise<unknown>;

function response(ok: boolean, status: number, json: JsonFn) {
  return { ok, status, json: vi.fn(json) };
}
const jsonOf = (value: unknown): JsonFn => async () => value;
const notJson = (): JsonFn => async () => {
  throw new SyntaxError("Unexpected token < in JSON at position 0");
};

function stub(res: ReturnType<typeof response>) {
  return vi.fn<typeof fetch>(async () => res as unknown as Response);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ─── RequestInit: byte-identical to the call sites ─────────────────────────

describe("apiFetch — the request it sends", () => {
  it("no options → fetch(url) with exactly ONE argument (no init at all)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith("/api/x");
    expect(fetchImpl.mock.calls[0]).toHaveLength(1);
  });

  it("response-only options (parse / errorBody) still send a one-argument call", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { fetchImpl, parse: "none", errorBody: "skip" });
    expect(fetchImpl.mock.calls[0]).toHaveLength(1);
  });

  it("method only → { method } and nothing else", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "POST", fetchImpl });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init).toEqual({ method: "POST" });
    expect(Object.keys(init)).toEqual(["method"]);
  });

  it("an explicit GET is kept (the helper never adds or drops a method)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "GET", fetchImpl });
    expect(fetchImpl.mock.calls[0][1]).toEqual({ method: "GET" });
  });

  it("body → method, Content-Type header, JSON string — in that key order", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "PATCH", body: { results: [{ pairingId: "p1", result: "DRAW" }] }, fetchImpl });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init).toEqual({
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results: [{ pairingId: "p1", result: "DRAW" }] }),
    });
    expect(Object.keys(init)).toEqual(["method", "headers", "body"]);
    expect(init.body).toBe('{"results":[{"pairingId":"p1","result":"DRAW"}]}');
  });

  it("body without a method → no method key", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { body: { a: 1 }, fetchImpl });
    expect(Object.keys(fetchImpl.mock.calls[0][1] as RequestInit)).toEqual(["headers", "body"]);
  });

  it.each([
    ["null", null, "null"],
    ["false", false, "false"],
    ["0", 0, "0"],
    ["empty string", "", '""'],
  ])("body %s is still sent (only undefined means 'no body')", async (_l, body, expected) => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "POST", body, fetchImpl });
    expect((fetchImpl.mock.calls[0][1] as RequestInit).body).toBe(expected);
  });

  it("body: undefined is the same as no body", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "DELETE", body: undefined, fetchImpl });
    expect(fetchImpl.mock.calls[0][1]).toEqual({ method: "DELETE" });
  });

  it("body + extra headers → Content-Type first, then the caller's headers", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "POST", body: { a: 1 }, headers: { Accept: "application/json" }, fetchImpl });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init.headers).toEqual({ "Content-Type": "application/json", Accept: "application/json" });
    expect(Object.keys(init.headers as Record<string, string>)).toEqual(["Content-Type", "Accept"]);
  });

  it("headers without a body are sent verbatim (POST with a Content-Type and no body)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", { method: "POST", headers: { "Content-Type": "application/json" }, fetchImpl });
    expect(fetchImpl.mock.calls[0][1]).toEqual({ method: "POST", headers: { "Content-Type": "application/json" } });
  });

  it("headers only (GET with Accept) → { headers }", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x?check=1", { headers: { Accept: "application/json" }, fetchImpl });
    expect(fetchImpl.mock.calls[0][1]).toEqual({ headers: { Accept: "application/json" } });
  });

  it("rawBody (FormData) → { method, body } with the same object and NO headers key", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    const form = new FormData();
    form.append("file", new Blob(["x"]), "x.trf");
    await apiFetch("/api/x", { method: "POST", rawBody: form, fetchImpl });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(Object.keys(init)).toEqual(["method", "body"]);
    expect(init.body).toBe(form);
  });

  it("rawBody + verbatim headers (lowercase content-type, pre-serialised JSON)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await apiFetch("/api/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      rawBody: JSON.stringify({ caption: "c" }),
      fetchImpl,
    });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init).toEqual({ method: "PATCH", headers: { "content-type": "application/json" }, body: '{"caption":"c"}' });
    expect(Object.keys(init)).toEqual(["method", "headers", "body"]);
  });

  it("cache + signal → { cache, signal } in that order, signal by reference", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    const ctrl = new AbortController();
    await apiFetch("/api/x", { cache: "no-store", signal: ctrl.signal, fetchImpl });
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(Object.keys(init)).toEqual(["cache", "signal"]);
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBe(ctrl.signal);
  });

  it("all request keys together keep the order method, headers, body, cache, signal", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    const ctrl = new AbortController();
    await apiFetch("/api/x", { signal: ctrl.signal, cache: "no-store", body: 1, method: "PUT", fetchImpl });
    expect(Object.keys(fetchImpl.mock.calls[0][1] as RequestInit)).toEqual(["method", "headers", "body", "cache", "signal"]);
  });

  it("body and rawBody together are a programming error (nothing is sent)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await expect(apiFetch("/api/x", { method: "POST", body: {}, rawBody: "x", fetchImpl })).rejects.toThrow(TypeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("body plus a caller Content-Type header in any casing is rejected (use rawBody)", async () => {
    const fetchImpl = stub(response(true, 200, jsonOf({})));
    await expect(
      apiFetch("/api/x", { method: "POST", body: {}, headers: { "content-type": "text/plain" }, fetchImpl }),
    ).rejects.toThrow(TypeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("defaults to the global fetch, looked up at call time (vi.stubGlobal works after import)", async () => {
    const globalFetch = stub(response(true, 200, jsonOf({ ok: 1 })));
    vi.stubGlobal("fetch", globalFetch);
    const r = await apiFetch("/api/tournaments/t1/checklist");
    expect(globalFetch).toHaveBeenCalledWith("/api/tournaments/t1/checklist");
    expect(globalFetch.mock.calls[0]).toHaveLength(1);
    expect(r).toEqual({ ok: true, status: 200, data: { ok: 1 } });
  });
});

// ─── Success responses ──────────────────────────────────────────────────────

describe("apiFetch — success responses", () => {
  it("parse json (default) → { ok: true, status, data }", async () => {
    const fetchImpl = stub(response(true, 201, jsonOf({ id: "t9" })));
    expect(await apiFetch("/api/x", { method: "POST", fetchImpl })).toEqual({ ok: true, status: 201, data: { id: "t9" } });
  });

  it("parse json rethrows the body's own parse error (same object as res.json() threw)", async () => {
    const err = new SyntaxError("bad json");
    const res = response(true, 200, async () => {
      throw err;
    });
    await expect(apiFetch("/api/x", { fetchImpl: stub(res) })).rejects.toBe(err);
  });

  it("parse none → the body is never read; data is undefined", async () => {
    const res = response(true, 204, notJson());
    const r = await apiFetch("/api/x", { method: "DELETE", parse: "none", fetchImpl: stub(res) });
    expect(r).toEqual({ ok: true, status: 204, data: undefined });
    expect(res.json).not.toHaveBeenCalled();
  });

  it("parse lenient → a non-JSON success body becomes {}", async () => {
    const r = await apiFetch("/api/x", { method: "POST", parse: "lenient", fetchImpl: stub(response(true, 200, notJson())) });
    expect(r).toEqual({ ok: true, status: 200, data: {} });
  });

  it("parse lenient → a JSON success body is returned as-is", async () => {
    const r = await apiFetch("/api/x", { parse: "lenient", fetchImpl: stub(response(true, 200, jsonOf({ html: "<p/>" }))) });
    expect(r).toEqual({ ok: true, status: 200, data: { html: "<p/>" } });
  });

  it("res.json() is called exactly once", async () => {
    const res = response(true, 200, jsonOf([1, 2]));
    await apiFetch("/api/x", { fetchImpl: stub(res) });
    expect(res.json).toHaveBeenCalledTimes(1);
  });
});

// ─── Error responses ────────────────────────────────────────────────────────

describe("apiFetch — error responses", () => {
  const body = {
    error: "Spieler nicht sortiert",
    code: "PARTICIPANTS_NOT_SORTED",
    details: ["a", "b"],
    violations: [{ startingRank: 2 }],
    count: 3,
    affectedNames: ["X"],
  };

  it.each(["lenient", "strict"] as const)("errorBody %s with a JSON body → error, details and the whole body", async (mode) => {
    const res = response(false, 409, jsonOf(body));
    const r = await apiFetch("/api/x", { method: "POST", errorBody: mode, fetchImpl: stub(res) });
    expect(r).toEqual({ ok: false, status: 409, error: body.error, details: body.details, body });
    expect(res.json).toHaveBeenCalledTimes(1);
  });

  it("lenient is the default", async () => {
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(false, 500, notJson())) });
    expect(r).toEqual({ ok: false, status: 500, error: undefined, details: undefined, body: {} });
  });

  it("lenient with a non-JSON body → body {} (like `.json().catch(() => ({}))`)", async () => {
    const r = await apiFetch("/api/x", { errorBody: "lenient", fetchImpl: stub(response(false, 502, notJson())) });
    expect(r).toEqual({ ok: false, status: 502, error: undefined, details: undefined, body: {} });
  });

  it("strict with a non-JSON body rethrows the parse error itself (like an unguarded `await res.json()`)", async () => {
    const err = new SyntaxError("Unexpected token <");
    const res = response(false, 500, async () => {
      throw err;
    });
    await expect(apiFetch("/api/x", { errorBody: "strict", fetchImpl: stub(res) })).rejects.toBe(err);
  });

  it("skip → the body is never read", async () => {
    const res = response(false, 404, jsonOf(body));
    const r = await apiFetch("/api/x", { errorBody: "skip", fetchImpl: stub(res) });
    expect(r).toEqual({ ok: false, status: 404, error: undefined, details: undefined, body: {} });
    expect(res.json).not.toHaveBeenCalled();
  });

  it("the success parse mode does not affect error handling (parse none + strict)", async () => {
    const res = response(false, 400, jsonOf({ error: "nope" }));
    const r = await apiFetch("/api/x", { parse: "none", errorBody: "strict", fetchImpl: stub(res) });
    expect(r).toMatchObject({ ok: false, error: "nope" });
  });

  it("Zod-shaped details are passed through untouched", async () => {
    const issues = { formErrors: [], fieldErrors: { name: ["Required"] } };
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(false, 400, jsonOf({ error: "Validation failed", details: issues }))) });
    expect(r).toMatchObject({ ok: false, details: issues });
  });

  it("an error body of JSON null → body null, error/details undefined (no throw)", async () => {
    const r = await apiFetch("/api/x", { errorBody: "strict", fetchImpl: stub(response(false, 500, jsonOf(null))) });
    expect(r).toEqual({ ok: false, status: 500, error: undefined, details: undefined, body: null });
  });

  it("an empty-string error stays an empty string (so `r.error || x` and `r.error ?? x` keep their meaning)", async () => {
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(false, 400, jsonOf({ error: "" }))) });
    expect(r).toMatchObject({ ok: false, error: "" });
  });
});

// ─── Network errors ─────────────────────────────────────────────────────────

describe("apiFetch — network errors propagate", () => {
  it("a rejected fetch rejects apiFetch with the same error", async () => {
    const err = new TypeError("Failed to fetch");
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw err;
    });
    await expect(apiFetch("/api/x", { method: "POST", body: {}, fetchImpl })).rejects.toBe(err);
  });

  it("an AbortError propagates unchanged", async () => {
    const err = new DOMException("The operation was aborted.", "AbortError");
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw err;
    });
    await expect(apiFetch("/api/x", { cache: "no-store", fetchImpl })).rejects.toBe(err);
  });

  it("keeps a call site's try / catch / finally shape working", async () => {
    const order: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("offline");
    });
    try {
      await apiFetch("/api/x", { fetchImpl });
      order.push("after");
    } catch {
      order.push("catch");
    } finally {
      order.push("finally");
    }
    expect(order).toEqual(["catch", "finally"]);
  });
});

// ─── Typing ─────────────────────────────────────────────────────────────────

describe("apiFetch — errors while reading the body", () => {
  const abortDuringRead = (): JsonFn => async () => {
    throw new DOMException("The operation was aborted.", "AbortError");
  };

  it("an abort during the error-body read rejects in strict mode", async () => {
    const r = apiFetch("/api/x", { errorBody: "strict", fetchImpl: stub(response(false, 500, abortDuringRead())) });
    await expect(r).rejects.toMatchObject({ name: "AbortError" });
  });

  it("an abort during the error-body read is swallowed into {} in lenient mode", async () => {
    const r = await apiFetch("/api/x", { errorBody: "lenient", fetchImpl: stub(response(false, 500, abortDuringRead())) });
    expect(r).toEqual({ ok: false, status: 500, error: undefined, details: undefined, body: {} });
  });

  it("an abort during the success-body read rejects with parse json", async () => {
    const r = apiFetch("/api/x", { fetchImpl: stub(response(true, 200, abortDuringRead())) });
    await expect(r).rejects.toMatchObject({ name: "AbortError" });
  });

  it("an abort during the success-body read is swallowed into {} with parse lenient", async () => {
    const r = await apiFetch("/api/x", { parse: "lenient", fetchImpl: stub(response(true, 200, abortDuringRead())) });
    expect(r).toEqual({ ok: true, status: 200, data: {} });
  });
});

describe("apiFetch — non-object JSON error bodies", () => {
  it("JSON null in lenient mode → body null (not {}), error/details undefined", async () => {
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(false, 400, jsonOf(null))) });
    expect(r).toEqual({ ok: false, status: 400, error: undefined, details: undefined, body: null });
  });

  it.each([
    ["a string", "Bad request"],
    ["a number", 42],
    ["a boolean", false],
  ])("a primitive body (%s) arrives as that value, error/details undefined", async (_label, value) => {
    for (const errorBody of ["lenient", "strict"] as const) {
      const r = await apiFetch("/api/x", { errorBody, fetchImpl: stub(response(false, 422, jsonOf(value))) });
      expect(r).toEqual({ ok: false, status: 422, error: undefined, details: undefined, body: value });
    }
  });

  it("an array body arrives as the array, error/details undefined", async () => {
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(false, 400, jsonOf(["a", "b"]))) });
    expect(r).toEqual({ ok: false, status: 400, error: undefined, details: undefined, body: ["a", "b"] });
  });
});

describe("apiFetch — result typing", () => {
  it("narrows on ok", async () => {
    const r = await apiFetch<{ id: string }>("/api/x", { fetchImpl: stub(response(true, 200, jsonOf({ id: "a" }))) });
    expectTypeOf(r).toEqualTypeOf<ApiResult<{ id: string }, ApiErrorBody>>();
    if (r.ok) {
      expectTypeOf(r.data).toEqualTypeOf<{ id: string }>();
      expectTypeOf(r.status).toEqualTypeOf<number>();
    } else {
      expectTypeOf(r.error).toEqualTypeOf<string | undefined>();
      expectTypeOf(r.details).toEqualTypeOf<unknown>();
      expectTypeOf(r.body).toEqualTypeOf<ApiErrorBody>();
    }
    expect(r.ok).toBe(true);
  });

  it("takes a custom error-body type", async () => {
    type Conflict = ApiErrorBody & { tiedMatches?: { slotNumber: number }[]; roundNumber?: number };
    const r = await apiFetch<unknown, Conflict>("/api/x", { fetchImpl: stub(response(false, 400, jsonOf({ tiedMatches: [], roundNumber: 2 }))) });
    if (!r.ok) {
      expectTypeOf(r.body).toEqualTypeOf<Conflict>();
      expect(r.body.roundNumber).toBe(2);
    }
    expect(r.ok).toBe(false);
  });

  it("defaults T to unknown", async () => {
    const r = await apiFetch("/api/x", { fetchImpl: stub(response(true, 200, jsonOf(1))) });
    if (r.ok) expectTypeOf(r.data).toEqualTypeOf<unknown>();
  });
});
