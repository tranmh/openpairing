// Loopback dispatcher for MCP tools (docs/plans/mcp-full-surface.md A6).
//
// MCP tools reach business logic through the existing REST route handlers:
// an HTTP request to this same server, authenticated with the caller's
// personal API token. Auth, validation, audit, auto-backup and error shape
// stay identical for UI and MCP callers — the REST layer is the single
// enforcement point. The pre-flight scope check here only produces a
// friendlier refusal before the hop.

import { locales } from "@/i18n/config";
import { NAME_LOCALE_HEADER, isSupportedLocale } from "@/lib/stages/name-locale";
import { classifyApiRequest } from "@/lib/api-token/scope";
import { getInternalApiBaseUrl } from "@/lib/url/internal-api-base-url";
import type { McpAuthInfo } from "./auth";

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface CallApiFile {
  field: string;
  filename: string;
  contentType: string;
  base64: string;
}

export interface CallApiOptions {
  method: ApiMethod;
  /** Must start with "/api/"; no "..", "//", backslashes, query or fragment. */
  path: string;
  query?: Record<string, string | number | boolean | string[] | undefined>;
  /** JSON unless `files` is given (then a flat object of extra form fields). */
  body?: unknown;
  /** → multipart/form-data, ≤ MAX_UPLOAD_BYTES decoded (the proxy buffers 10 MB). */
  files?: CallApiFile[];
  /** null → anonymous (public routes). */
  auth: McpAuthInfo | null;
  /** Default "en" so MCP clients (LLMs) get English errors. Sent as NEXT_LOCALE cookie. */
  locale?: string;
  /**
   * Locale for names the route generates and persists (stage names, group
   * labels). Sent as `x-openpairing-name-locale` when it is a supported locale;
   * omitted otherwise, and the route then names data in `locale`. See
   * src/lib/stages/name-locale.ts.
   */
  nameLocale?: string;
  /** Forwarded as x-forwarded-for so per-IP route limiters see the real client. */
  clientIp?: string;
  /** Default 55 s (the MCP route's maxDuration is 60 s). */
  timeoutMs?: number;
  /** Caller cancellation (e.g. the MCP SDK's `extra.signal`). */
  signal?: AbortSignal;
  /** Default 8 MB. */
  maxResponseBytes?: number;
}

type CallApiMeta = {
  status: number;
  ok: boolean;
  contentType: string;
  filename?: string;
};

export type CallApiResult = CallApiMeta &
  (
    | { bodyKind: "json"; json: unknown }
    | { bodyKind: "text"; text: string }
    | { bodyKind: "binary"; base64: string }
    | { bodyKind: "empty" }
  );

export const DEFAULT_TIMEOUT_MS = 55_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MCP_VIA_HEADER = "x-openpairing-via";

/**
 * Thrown by callApiJson on any non-2xx response (fields mirror the REST
 * error shape `{ error, details?, code? }`) and by callApi for failures that
 * never produced a REST response (bad path, timeout, network, size caps).
 */
export class ApiCallError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: string,
    public readonly details?: unknown,
    public readonly code?: string,
  ) {
    super(error);
    this.name = "ApiCallError";
  }
}

// ─── Request building ───────────────────────────────────────────────────

export function assertSafeApiPath(path: string): void {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    throw new ApiCallError(400, `Invalid API path: ${path}`, undefined, "invalidPath");
  }
  const bad =
    !path.startsWith("/api/") ||
    /[?#\\]/.test(path) ||
    /[\\]/.test(decoded) ||
    path.includes("//") ||
    decoded.includes("//") ||
    decoded.split("/").some((seg) => seg === ".." || seg === ".") ||
    /[\u0000-\u001f\s]/.test(decoded);
  if (bad) {
    throw new ApiCallError(400, `Invalid API path: ${path}`, undefined, "invalidPath");
  }
}

export function buildApiUrl(path: string, query?: CallApiOptions["query"]): string {
  assertSafeApiPath(path);
  const url = new URL(path, getInternalApiBaseUrl() + "/");
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) url.searchParams.append(key, v);
      } else {
        url.searchParams.append(key, String(value));
      }
    }
  }
  return url.toString();
}

function normalizeLocale(locale: string | undefined): string {
  return locale && (locales as readonly string[]).includes(locale) ? locale : "en";
}

function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function buildMultipart(body: unknown, files: CallApiFile[]): FormData {
  const form = new FormData();
  let total = 0;
  if (body !== undefined && body !== null) {
    if (typeof body !== "object" || Array.isArray(body)) {
      throw new ApiCallError(400, "Multipart body must be a flat object of form fields", undefined, "invalidBody");
    }
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (value === undefined) continue;
      form.append(key, typeof value === "string" ? value : JSON.stringify(value));
    }
  }
  for (const file of files) {
    const bytes = base64ToBytes(file.base64);
    total += bytes.byteLength;
    if (total > MAX_UPLOAD_BYTES) {
      throw new ApiCallError(
        413,
        `Upload too large (max ${MAX_UPLOAD_BYTES} bytes)`,
        undefined,
        "uploadTooLarge",
      );
    }
    form.append(file.field, new Blob([bytes as BlobPart], { type: file.contentType }), file.filename);
  }
  return form;
}

/**
 * Cheap token-scope pre-check mirroring resolveApiSession(); REST remains
 * the authority. Returns null when the call may proceed.
 */
export function preflightApiCall(
  method: string,
  path: string,
  auth: McpAuthInfo | null,
): { status: 403; code: string; error: string } | null {
  if (!auth) return null;
  const cls = classifyApiRequest(method, path);
  if (cls.cookieOnly) {
    return {
      status: 403,
      code: "apiTokenCookieOnly",
      error: "This action is not available with an API token; sign in through the browser",
    };
  }
  if (cls.mutating && auth.scope !== "READ_WRITE") {
    return {
      status: 403,
      code: "apiTokenReadOnly",
      error: "This API token is read-only; a READ_WRITE token is required for this action",
    };
  }
  if (cls.destructive && !auth.allowDestructive) {
    return {
      status: 403,
      code: "apiTokenDestructiveRequired",
      error: 'This action is destructive; the API token needs the "allow destructive actions" permission',
    };
  }
  return null;
}

// ─── Response handling ──────────────────────────────────────────────────

export function filenameFromContentDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const star = /filename\*\s*=\s*([^;]+)/i.exec(header);
  if (star) {
    const raw = star[1].trim().replace(/^"(.*)"$/, "$1");
    const value = raw.replace(/^[\w-]+'[^']*'/, "");
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  const plain = /filename\s*=\s*("((?:\\.|[^"\\])*)"|[^;]+)/i.exec(header);
  if (plain) {
    const v = plain[2] !== undefined ? plain[2].replace(/\\(.)/g, "$1") : plain[1].trim();
    return v || undefined;
  }
  return undefined;
}

function isJsonContentType(ct: string): boolean {
  return /^application\/(?:[\w.+-]+\+)?json\b/i.test(ct);
}

function isTextContentType(ct: string): boolean {
  return (
    /^text\//i.test(ct) ||
    /^application\/(?:[\w.+-]+\+)?xml\b/i.test(ct) ||
    /^application\/(?:javascript|ecmascript|x-ndjson|x-www-form-urlencoded)\b/i.test(ct) ||
    /^image\/svg\+xml\b/i.test(ct)
  );
}

async function readCapped(res: Response, maxBytes: number, request: string): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge(maxBytes, request);
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge(maxBytes, request);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** `request` is "<METHOD> <path?query>" so the caller knows what to fetch directly. */
function tooLarge(maxBytes: number, request: string): ApiCallError {
  return new ApiCallError(
    502,
    `Response too large (max ${maxBytes} bytes); download it from the REST endpoint directly: ${request}`,
    undefined,
    "responseTooLarge",
  );
}

async function toResult(res: Response, maxBytes: number, request: string): Promise<CallApiResult> {
  const contentType = res.headers.get("content-type") ?? "";
  const filename = filenameFromContentDisposition(res.headers.get("content-disposition"));
  const meta: CallApiMeta = {
    status: res.status,
    ok: res.ok,
    contentType,
    ...(filename ? { filename } : {}),
  };

  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => {});
    const location = res.headers.get("location");
    return {
      ...meta,
      ok: false,
      bodyKind: "json",
      json: {
        error: `Unexpected redirect (HTTP ${res.status})${location ? ` to ${location}` : ""}`,
        code: "unexpectedRedirect",
      },
    };
  }

  if (res.status === 204 || res.status === 205) {
    await res.body?.cancel().catch(() => {});
    return { ...meta, bodyKind: "empty" };
  }

  const bytes = await readCapped(res, maxBytes, request);
  if (bytes.byteLength === 0) return { ...meta, bodyKind: "empty" };

  if (isJsonContentType(contentType)) {
    const text = new TextDecoder().decode(bytes);
    try {
      return { ...meta, bodyKind: "json", json: JSON.parse(text) };
    } catch {
      return { ...meta, bodyKind: "text", text };
    }
  }
  if (isTextContentType(contentType)) {
    return { ...meta, bodyKind: "text", text: new TextDecoder().decode(bytes) };
  }
  return { ...meta, bodyKind: "binary", base64: Buffer.from(bytes).toString("base64") };
}

// ─── Public API ─────────────────────────────────────────────────────────

export async function callApi(o: CallApiOptions): Promise<CallApiResult> {
  const url = buildApiUrl(o.path, o.query);
  if (o.signal?.aborted) {
    throw new ApiCallError(499, "Request aborted", undefined, "aborted");
  }

  const denied = preflightApiCall(o.method, o.path, o.auth);
  if (denied) {
    return {
      status: denied.status,
      ok: false,
      contentType: "application/json",
      bodyKind: "json",
      json: { error: denied.error, code: denied.code },
    };
  }

  const headers = new Headers();
  headers.set("Accept", "application/json, text/*;q=0.9, */*;q=0.8");
  // Only NEXT_LOCALE — never forward the MCP client's own cookies.
  headers.set("Cookie", `NEXT_LOCALE=${normalizeLocale(o.locale)}`);
  headers.set(MCP_VIA_HEADER, "mcp");
  if (isSupportedLocale(o.nameLocale)) headers.set(NAME_LOCALE_HEADER, o.nameLocale);
  if (o.auth) headers.set("Authorization", `Bearer ${o.auth.token}`);
  if (o.clientIp) headers.set("x-forwarded-for", o.clientIp);

  let body: BodyInit | undefined;
  if (o.files && o.files.length > 0) {
    if (o.method === "GET") {
      throw new ApiCallError(400, "GET requests cannot upload files", undefined, "invalidBody");
    }
    body = buildMultipart(o.body, o.files);
  } else if (o.body !== undefined) {
    if (o.method === "GET") {
      throw new ApiCallError(400, "GET requests cannot have a body", undefined, "invalidBody");
    }
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(o.body);
  }

  const timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (o.signal) {
    if (o.signal.aborted) controller.abort();
    else o.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    let res: Response;
    try {
      res = await fetch(url, {
        method: o.method,
        headers,
        body,
        redirect: "manual",
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (err) {
      throw mapFetchError(err, timedOut, timeoutMs);
    }
    try {
      const target = new URL(url);
      return await toResult(
        res,
        o.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
        `${o.method} ${target.pathname}${target.search}`,
      );
    } catch (err) {
      if (err instanceof ApiCallError) throw err;
      throw mapFetchError(err, timedOut, timeoutMs);
    }
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", onExternalAbort);
  }
}

function mapFetchError(err: unknown, timedOut: boolean, timeoutMs: number): ApiCallError {
  if (timedOut) {
    return new ApiCallError(504, `Request timed out after ${timeoutMs} ms`, undefined, "timeout");
  }
  const name = (err as { name?: string } | null)?.name;
  if (name === "AbortError") {
    return new ApiCallError(499, "Request aborted", undefined, "aborted");
  }
  const message = err instanceof Error ? err.message : String(err);
  return new ApiCallError(502, `Loopback request failed: ${message}`, undefined, "networkError");
}

/**
 * callApi + JSON expectation. Throws ApiCallError(status, error, details?,
 * code?) on non-2xx, passing the REST error body through unchanged.
 * A 2xx empty body resolves to undefined.
 */
export async function callApiJson<T = unknown>(o: CallApiOptions): Promise<T> {
  const r = await callApi(o);
  if (!r.ok) {
    if (r.bodyKind === "json" && r.json && typeof r.json === "object") {
      const j = r.json as { error?: unknown; details?: unknown; code?: unknown };
      throw new ApiCallError(
        r.status,
        typeof j.error === "string" ? j.error : `HTTP ${r.status}`,
        j.details,
        typeof j.code === "string" ? j.code : undefined,
      );
    }
    const text = r.bodyKind === "text" ? r.text.slice(0, 500) : "";
    throw new ApiCallError(r.status, text || `HTTP ${r.status}`);
  }
  if (r.bodyKind === "json") return r.json as T;
  if (r.bodyKind === "empty") return undefined as T;
  throw new ApiCallError(
    r.status,
    `Expected a JSON response but got ${r.bodyKind} (${r.contentType || "no content-type"})`,
    undefined,
    "unexpectedContentType",
  );
}
