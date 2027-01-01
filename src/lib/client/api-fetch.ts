/**
 * Client-side helper for calls to this app's own `/api/...` routes.
 *
 * It replaces the raw `fetch(` call sites in src/components and the client
 * files of src/app WITHOUT changing what they do: the request it sends is
 * byte-identical to the hand-written one, and every way those sites read a
 * response maps to an option (docs/plans/client-api-fetch-sweep-guide.md).
 *
 * Deliberately dependency-free: no next/*, no toasts, no i18n. Call sites keep
 * their own `toast.error(r.error || t("…"), { … })` so toast options and the
 * literal i18n keys (scanned by src/i18n tests) stay where they are.
 *
 * Errors from `fetch` itself — a network failure, or an abort before the
 * response arrives — are NOT caught: they reject exactly as `fetch` did, so
 * existing try / catch / finally shapes keep working. An error raised while
 * the BODY is read (a non-JSON body, or an abort that lands during the read)
 * depends on the read mode: the strict modes (`parse: "json"`,
 * `errorBody: "strict"`) reject with it, the lenient modes (`parse:
 * "lenient"`, `errorBody: "lenient"`) swallow it into `{}`, exactly like the
 * `.json().catch(() => ({}))` they replace — an abort included.
 */

/** The error body shape this app's API routes answer with. */
export interface ApiErrorBody {
  error?: string;
  details?: unknown;
  code?: string;
  [k: string]: unknown;
}

export type ApiResult<T, E = ApiErrorBody> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      /**
       * `body.error` as the server sent it (not validated), `undefined` without
       * one — and for a JSON body that is not an object (`null`, a number, a
       * string).
       */
      error: string | undefined;
      /** `body.details` as the server sent it (string[] or Zod issues, route-dependent); `undefined` like `error`. */
      details: unknown;
      /**
       * The whole parsed error body: `{}` when not read (`errorBody: "skip"`) or
       * not JSON in lenient mode; otherwise the JSON value as parsed, so a JSON
       * `null` or primitive body arrives as that value (not `{}`) despite the
       * `E` type — `body.error` on a `null` body throws at the call site.
       */
      body: E;
    };

export interface ApiFetchOptions {
  /** Sent only when given — the helper never adds a default method. */
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /**
   * JSON request body: sent as `JSON.stringify(body)` with
   * `"Content-Type": "application/json"`, only when `!== undefined`.
   */
  body?: unknown;
  /** Any other body (FormData, a pre-serialised string, …): sent as-is, no header added. */
  rawBody?: BodyInit;
  /**
   * Extra headers, a plain object sent verbatim (after the JSON Content-Type
   * when `body` is set). A caller Content-Type together with `body` is
   * rejected; use `rawBody` for a hand-built Content-Type.
   */
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** The request outlives the page being closed or reloaded (`fetch`'s `keepalive`). */
  keepalive?: boolean;
  cache?: RequestCache;
  /**
   * How a non-2xx body is read:
   * - "lenient" (default): `await res.json().catch(() => ({}))`
   * - "strict": `await res.json()` — a non-JSON body rethrows the parse error
   * - "skip": the body is not read (`body` is `{}`)
   */
  errorBody?: "lenient" | "strict" | "skip";
  /**
   * How a 2xx body is read:
   * - "json" (default): `await res.json()` — a non-JSON body rethrows
   * - "lenient": `await res.json().catch(() => ({}))`
   * - "none": the body is not read (`data` is `undefined`)
   */
  parse?: "json" | "lenient" | "none";
  /**
   * Injectable fetch (tests, injected seams); defaults to the global `fetch`,
   * looked up per call. Called with one argument when no request option is set.
   */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

function hasContentType(headers: Record<string, string>): boolean {
  return Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
}

/**
 * The RequestInit a hand-written call site would pass, or `undefined` when it
 * would call `fetch(url)` with a single argument.
 */
function buildInit(options: ApiFetchOptions): RequestInit | undefined {
  const { method, body, rawBody, headers, cache, signal, keepalive } = options;
  if (body !== undefined && rawBody !== undefined) {
    throw new TypeError("apiFetch: pass either `body` (JSON) or `rawBody`, not both");
  }
  if (body !== undefined && headers && hasContentType(headers)) {
    throw new TypeError("apiFetch: `body` sets the JSON Content-Type; use `rawBody` for a custom one");
  }

  const init: RequestInit = {};
  if (method !== undefined) init.method = method;
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json", ...headers };
    init.body = JSON.stringify(body);
  } else {
    if (headers !== undefined) init.headers = headers;
    if (rawBody !== undefined) init.body = rawBody;
  }
  if (cache !== undefined) init.cache = cache;
  if (signal !== undefined) init.signal = signal;
  if (keepalive !== undefined) init.keepalive = keepalive;
  return Object.keys(init).length > 0 ? init : undefined;
}

async function readBody(res: Response, mode: "strict" | "lenient" | "skip"): Promise<unknown> {
  if (mode === "skip") return undefined;
  if (mode === "lenient") return res.json().catch(() => ({}));
  return res.json();
}

function field(body: unknown, key: "error" | "details"): unknown {
  return body !== null && typeof body === "object" ? (body as Record<string, unknown>)[key] : undefined;
}

export async function apiFetch<T = unknown, E = ApiErrorBody>(
  url: string,
  options: ApiFetchOptions = {},
): Promise<ApiResult<T, E>> {
  const init = buildInit(options);
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const res = init === undefined ? await doFetch(url) : await doFetch(url, init);

  if (res.ok) {
    const parse = options.parse ?? "json";
    const data = parse === "none" ? undefined : await readBody(res, parse === "lenient" ? "lenient" : "strict");
    return { ok: true, status: res.status, data: data as T };
  }

  const mode = options.errorBody ?? "lenient";
  const parsed = await readBody(res, mode);
  const body = mode === "skip" ? {} : parsed;
  return {
    ok: false,
    status: res.status,
    error: field(body, "error") as string | undefined,
    details: field(body, "details"),
    body: body as E,
  };
}
