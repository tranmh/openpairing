import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  ApiCallError,
  MAX_UPLOAD_BYTES,
  buildApiUrl,
  callApi,
  callApiJson,
  filenameFromContentDisposition,
  preflightApiCall,
} from "../api-client";
import type { McpAuthInfo } from "../auth";
import { getInternalApiBaseUrl } from "@/lib/url/internal-api-base-url";

const fetchMock = vi.fn();

const AUTH: McpAuthInfo = {
  token: `opk_${"1".repeat(64)}`,
  tokenId: "tok1",
  userId: "u1",
  email: "a@x",
  role: "ARBITER",
  scope: "READ_WRITE",
  allowDestructive: false,
};

function lastCall(): { url: string; init: RequestInit & { headers: Headers } } {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, init };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const savedEnv = { ...process.env };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  delete process.env.INTERNAL_API_BASE_URL;
  delete process.env.PORT;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  process.env = { ...savedEnv };
});

describe("getInternalApiBaseUrl", () => {
  it("defaults to 127.0.0.1:3000, honours PORT and INTERNAL_API_BASE_URL", () => {
    expect(getInternalApiBaseUrl()).toBe("http://127.0.0.1:3000");
    process.env.PORT = "4100";
    expect(getInternalApiBaseUrl()).toBe("http://127.0.0.1:4100");
    process.env.INTERNAL_API_BASE_URL = "http://app:3000/";
    expect(getInternalApiBaseUrl()).toBe("http://app:3000");
  });
});

describe("buildApiUrl", () => {
  it("builds the loopback URL with query params", () => {
    expect(
      buildApiUrl("/api/tournaments/t1/standings", {
        round: 3,
        verbose: true,
        ids: ["a", "b"],
        skip: undefined,
      }),
    ).toBe("http://127.0.0.1:3000/api/tournaments/t1/standings?round=3&verbose=true&ids=a&ids=b");
  });

  it.each([
    "/tournaments",
    "api/tournaments",
    "/api/../admin",
    "/api/tournaments/%2e%2e/x",
    "/api//tournaments",
    "/api/tournaments?x=1",
    "/api/tournaments#x",
    "/api/a\\b",
    "http://evil.example/api/x",
    "/api/a%2F%2Fb",
  ])("rejects unsafe path %s", (p) => {
    expect(() => buildApiUrl(p)).toThrow(ApiCallError);
  });
});

describe("callApi request shape", () => {
  it("sends Bearer, locale cookie, via + xff headers, manual redirects", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    await callApi({
      method: "GET",
      path: "/api/tournaments/t1",
      auth: AUTH,
      clientIp: "1.2.3.4",
    });
    const { url, init } = lastCall();
    expect(url).toBe("http://127.0.0.1:3000/api/tournaments/t1");
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    const h = new Headers(init.headers);
    expect(h.get("authorization")).toBe(`Bearer ${AUTH.token}`);
    expect(h.get("cookie")).toBe("NEXT_LOCALE=en");
    expect(h.get("x-openpairing-via")).toBe("mcp");
    expect(h.get("x-forwarded-for")).toBe("1.2.3.4");
    expect(h.get("accept")).toContain("application/json");
    expect(init.body).toBeUndefined();
  });

  it("anonymous calls carry no Authorization; locale override is validated", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({}));
    await callApi({ method: "GET", path: "/api/public/tournaments", auth: null, locale: "de" });
    let h = new Headers(lastCall().init.headers);
    expect(h.get("authorization")).toBeNull();
    expect(h.get("cookie")).toBe("NEXT_LOCALE=de");
    expect(h.get("x-forwarded-for")).toBeNull();

    await callApi({ method: "GET", path: "/api/public/tournaments", auth: null, locale: "x; evil=1" });
    h = new Headers(lastCall().init.headers);
    expect(h.get("cookie")).toBe("NEXT_LOCALE=en");
  });

  it("sends the persisted-name locale as x-openpairing-name-locale, only when valid", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({}));
    await callApi({ method: "POST", path: "/api/tournaments/t1/stages", auth: AUTH, nameLocale: "de", body: {} });
    let h = new Headers(lastCall().init.headers);
    expect(h.get("x-openpairing-name-locale")).toBe("de");
    // The message locale is independent of it.
    expect(h.get("cookie")).toBe("NEXT_LOCALE=en");

    await callApi({ method: "GET", path: "/api/tournaments/t1", auth: AUTH, nameLocale: "x\r\nevil: 1" });
    h = new Headers(lastCall().init.headers);
    expect(h.get("x-openpairing-name-locale")).toBeNull();

    await callApi({ method: "GET", path: "/api/tournaments/t1", auth: AUTH });
    h = new Headers(lastCall().init.headers);
    expect(h.get("x-openpairing-name-locale")).toBeNull();
  });

  it("JSON-encodes the body", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: "p1" }, 201));
    await callApi({
      method: "POST",
      path: "/api/tournaments/t1/players",
      body: { name: "Carlsen" },
      auth: AUTH,
    });
    const { init } = lastCall();
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ name: "Carlsen" }));
  });

  it("refuses a GET body", async () => {
    await expect(
      callApi({ method: "GET", path: "/api/x/y", body: { a: 1 }, auth: null }),
    ).rejects.toMatchObject({ status: 400, code: "invalidBody" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("builds multipart from files + flat body fields", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ imported: 3 }));
    await callApi({
      method: "POST",
      path: "/api/tournaments/import",
      body: { format: "trf", options: { dryRun: true } },
      files: [
        {
          field: "file",
          filename: "t.trf",
          contentType: "text/plain",
          base64: Buffer.from("012 Test").toString("base64"),
        },
      ],
      auth: AUTH,
    });
    const { init } = lastCall();
    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;
    expect(form.get("format")).toBe("trf");
    expect(form.get("options")).toBe(JSON.stringify({ dryRun: true }));
    const file = form.get("file") as File;
    expect(file.name).toBe("t.trf");
    expect(await file.text()).toBe("012 Test");
    expect(new Headers(init.headers).get("content-type")).toBeNull();
  });

  it("caps upload size", async () => {
    const big = Buffer.alloc(MAX_UPLOAD_BYTES + 1).toString("base64");
    await expect(
      callApi({
        method: "POST",
        path: "/api/x/y",
        files: [{ field: "f", filename: "b", contentType: "application/octet-stream", base64: big }],
        auth: AUTH,
      }),
    ).rejects.toMatchObject({ status: 413, code: "uploadTooLarge" });
  });
});

describe("pre-flight scope check", () => {
  it("refuses before the hop, REST-shaped", async () => {
    const r = await callApi({ method: "DELETE", path: "/api/tournaments/t1", auth: AUTH });
    expect(r).toMatchObject({
      status: 403,
      ok: false,
      bodyKind: "json",
      json: { code: "apiTokenDestructiveRequired" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("covers read-only and cookie-only", () => {
    const ro = { ...AUTH, scope: "READ" as const };
    expect(preflightApiCall("PUT", "/api/tournaments/t1", ro)?.code).toBe("apiTokenReadOnly");
    expect(preflightApiCall("POST", "/api/me/tokens", AUTH)?.code).toBe("apiTokenCookieOnly");
    expect(preflightApiCall("GET", "/api/tournaments/t1", ro)).toBeNull();
    expect(preflightApiCall("DELETE", "/api/tournaments/t1", null)).toBeNull();
    expect(
      preflightApiCall("DELETE", "/api/tournaments/t1", { ...AUTH, allowDestructive: true }),
    ).toBeNull();
  });
});

describe("response classification", () => {
  it("json", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ a: 1 }));
    expect(await callApi({ method: "GET", path: "/api/x", auth: null })).toEqual({
      status: 200,
      ok: true,
      contentType: "application/json",
      bodyKind: "json",
      json: { a: 1 },
    });
  });

  it("text with a content-disposition filename", async () => {
    fetchMock.mockResolvedValue(
      new Response("012 TRF", {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "content-disposition": 'attachment; filename="open-2026.trf"',
        },
      }),
    );
    const r = await callApi({ method: "GET", path: "/api/tournaments/t1/export/trf", auth: AUTH });
    expect(r).toMatchObject({ bodyKind: "text", text: "012 TRF", filename: "open-2026.trf" });
  });

  it("binary → base64", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff]);
    fetchMock.mockResolvedValue(
      new Response(bytes, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": "attachment; filename*=UTF-8''Turnier%20%C3%A4.xlsx",
        },
      }),
    );
    const r = await callApi({ method: "GET", path: "/api/tournaments/t1/export/excel", auth: AUTH });
    expect(r.bodyKind).toBe("binary");
    if (r.bodyKind === "binary") expect(Buffer.from(r.base64, "base64")).toEqual(Buffer.from(bytes));
    expect(r.filename).toBe("Turnier ä.xlsx");
  });

  it("204 and empty bodies → empty", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect((await callApi({ method: "DELETE", path: "/api/x/1", auth: null })).bodyKind).toBe("empty");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 200 }));
    expect((await callApi({ method: "GET", path: "/api/x", auth: null })).bodyKind).toBe("empty");
  });

  it("invalid JSON falls back to text", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { headers: { "content-type": "application/json" } }));
    const r = await callApi({ method: "GET", path: "/api/x", auth: null });
    expect(r).toMatchObject({ bodyKind: "text", text: "<html>" });
  });

  it("passes non-2xx JSON bodies through unchanged", async () => {
    const body = { error: "Validation failed", details: [{ path: ["name"] }] };
    fetchMock.mockResolvedValue(jsonResponse(body, 400));
    const r = await callApi({ method: "POST", path: "/api/x", body: {}, auth: AUTH });
    expect(r).toMatchObject({ status: 400, ok: false, bodyKind: "json", json: body });
  });

  it("treats a 3xx as an error", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 307, headers: { location: "/login" } }));
    const r = await callApi({ method: "GET", path: "/api/x", auth: null });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(307);
    expect(r).toMatchObject({ bodyKind: "json", json: { code: "unexpectedRedirect" } });
  });

  it("enforces the response size cap (declared and streamed)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("x".repeat(20), { headers: { "content-type": "text/plain", "content-length": "20" } }),
    );
    await expect(
      callApi({ method: "GET", path: "/api/x", auth: null, maxResponseBytes: 10 }),
    ).rejects.toMatchObject({ code: "responseTooLarge" });

    fetchMock.mockResolvedValueOnce(new Response("y".repeat(20), { headers: { "content-type": "text/plain" } }));
    await expect(
      callApi({ method: "GET", path: "/api/x", auth: null, maxResponseBytes: 10 }),
    ).rejects.toMatchObject({ code: "responseTooLarge" });
  });

  it("names the method, path and query in the too-large error", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("x".repeat(20), { headers: { "content-type": "text/plain", "content-length": "20" } }),
    );
    const err = await callApi({
      method: "POST",
      path: "/api/tournaments/t1/export",
      query: { format: "xlsx" },
      auth: null,
      maxResponseBytes: 10,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiCallError);
    expect((err as ApiCallError).error).toContain("POST /api/tournaments/t1/export?format=xlsx");
  });
});

describe("timeouts, cancellation and network errors", () => {
  function hangingFetch() {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          const fail = () => {
            const e = new Error("aborted");
            e.name = "AbortError";
            reject(e);
          };
          if (init.signal?.aborted) return fail();
          init.signal?.addEventListener("abort", fail);
        }),
    );
  }

  it("times out with 504", async () => {
    hangingFetch();
    await expect(
      callApi({ method: "GET", path: "/api/x", auth: null, timeoutMs: 10 }),
    ).rejects.toMatchObject({ status: 504, code: "timeout" });
  });

  it("propagates an external abort signal", async () => {
    hangingFetch();
    const ac = new AbortController();
    const p = callApi({ method: "GET", path: "/api/x", auth: null, signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toMatchObject({ status: 499, code: "aborted" });
  });

  it("an already-aborted signal aborts immediately", async () => {
    hangingFetch();
    const ac = new AbortController();
    ac.abort();
    await expect(
      callApi({ method: "GET", path: "/api/x", auth: null, signal: ac.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
  });

  it("maps network failures to 502", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(callApi({ method: "GET", path: "/api/x", auth: null })).rejects.toMatchObject({
      status: 502,
      code: "networkError",
    });
  });
});

describe("callApiJson", () => {
  it("returns parsed JSON on 2xx", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: "t1" }));
    expect(await callApiJson<{ id: string }>({ method: "GET", path: "/api/x", auth: null })).toEqual({ id: "t1" });
  });

  it("returns undefined for empty 2xx", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await callApiJson({ method: "DELETE", path: "/api/x/1", auth: AUTH })).toBeUndefined();
  });

  it("throws ApiCallError carrying the REST error shape", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Forbidden", details: { a: 1 }, code: "X" }, 403));
    const err = await callApiJson({ method: "GET", path: "/api/x", auth: AUTH }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiCallError);
    expect(err).toMatchObject({ status: 403, error: "Forbidden", details: { a: 1 }, code: "X" });
  });

  it("throws on non-JSON error bodies and unexpected content", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500, headers: { "content-type": "text/plain" } }));
    await expect(callApiJson({ method: "GET", path: "/api/x", auth: null })).rejects.toMatchObject({
      status: 500,
      error: "boom",
    });
    fetchMock.mockResolvedValueOnce(new Response("plain", { headers: { "content-type": "text/plain" } }));
    await expect(callApiJson({ method: "GET", path: "/api/x", auth: null })).rejects.toMatchObject({
      code: "unexpectedContentType",
    });
  });
});

describe("filenameFromContentDisposition", () => {
  it("parses common forms", () => {
    expect(filenameFromContentDisposition(null)).toBeUndefined();
    expect(filenameFromContentDisposition("inline")).toBeUndefined();
    expect(filenameFromContentDisposition("attachment; filename=a.txt")).toBe("a.txt");
    expect(filenameFromContentDisposition('attachment; filename="a \\"b\\".txt"')).toBe('a "b".txt');
    expect(
      filenameFromContentDisposition("attachment; filename=\"fallback.txt\"; filename*=UTF-8''r%C3%A9el.txt"),
    ).toBe("réel.txt");
  });
});
