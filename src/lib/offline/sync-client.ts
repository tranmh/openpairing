/**
 * The binary's HTTP client to openpairing.org (docs/plans/offline-single-
 * binary.md, Phase 3b, A.2). Every call:
 *
 * - goes to the connected base URL with the arbiter's personal API token
 *   (`Authorization: Bearer`) — the token is never logged and never part of
 *   an error message;
 * - refuses plain `http://` to anything but a loopback host (tests run a
 *   local server; a venue network must never see the token in clear);
 * - follows no redirect to another origin (a same-origin redirect is
 *   followed up to three times, without the token leaving the origin);
 * - has a timeout, a cap on the answer's size, and Zod validation of the
 *   answer (the server's JSON shape is never trusted blindly);
 * - is retried with backoff only when it is idempotent (reads; a push whose
 *   `pushId` makes its repetition a replay, 3a's idempotency);
 * - sends request bodies above `GZIP_MIN_BYTES` gzip-compressed
 *   (`Content-Encoding: gzip`; the server's `readSyncBody` inflates them
 *   under the same size cap) — a 1 MB payload shrinks to ≈ 60–100 kB, which
 *   matters over a venue's mobile hotspot;
 * - carries the installation's id, version and system (Phase 3c counts
 *   them): headers on every call, and the `client` object of the bodies.
 *
 * Errors are one class, `SyncClientError`, with a `kind` the UI and the
 * background push map to texts and states (`describeSyncError`).
 */
import { gzipSync } from "node:zlib";
import { z } from "zod";
import type { SyncClientInfo } from "./installation";
import { remoteListSchema } from "./rating-list-transfer";

export const DEFAULT_SERVER_URL = "https://openpairing.org";

/** Bodies larger than this are sent gzip-compressed. */
export const GZIP_MIN_BYTES = 16 * 1024;
/** The largest answer read: a payload (as the server's own cap) or 1 MB for everything else. */
export const PAYLOAD_ANSWER_MAX_BYTES = 64 * 1024 * 1024;
export const SMALL_ANSWER_MAX_BYTES = 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 30_000;
/** A push / checkout / upload of a big tournament may take longer on a slow line. */
export const PAYLOAD_TIMEOUT_MS = 180_000;
/**
 * A rating-list stream that delivers no byte for this long is given up (and
 * resumed by the caller): the header timeout above ends when the answer's
 * headers arrive, a stalled body would otherwise wait for ever (finding 79).
 */
export const STREAM_IDLE_TIMEOUT_MS = 60_000;
const RETRY_DELAYS_MS = [500, 1500, 4000];
const MAX_REDIRECTS = 3;

export type SyncErrorKind =
  | "insecure-url"
  | "network"
  | "timeout"
  | "redirect"
  | "too-large"
  | "invalid-response"
  /** The server answered 4xx / 5xx; `status`, `code`, `serverMessage`, `body`. */
  | "http";

export class SyncClientError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    message: string,
    readonly details: { status?: number; code?: string; serverMessage?: string; body?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "SyncClientError";
  }
  get status(): number | undefined {
    return this.details.status;
  }
  get code(): string | undefined {
    return this.details.code;
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * The server URL as stored: `https://host[:port][/base]` without a trailing
 * slash; `http://` only for a loopback host. Throws `SyncClientError`
 * (`insecure-url`) otherwise — also for credentials, a query or a fragment.
 */
export function normalizeServerUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new SyncClientError("insecure-url", "not a URL");
  }
  if (url.username || url.password || url.search || url.hash) throw new SyncClientError("insecure-url", "URL with credentials, query or fragment");
  if (url.protocol === "http:") {
    if (!LOOPBACK.has(url.hostname)) throw new SyncClientError("insecure-url", "plain http is allowed only for localhost");
  } else if (url.protocol !== "https:") {
    throw new SyncClientError("insecure-url", "only https");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** The answer's `{ error, code, … }`, if it is one. */
function refusalOf(body: unknown): { code?: string; error?: string } {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const b = body as Record<string, unknown>;
    return { code: typeof b.code === "string" ? b.code : undefined, error: typeof b.error === "string" ? b.error : undefined };
  }
  return {};
}

/** Read a body up to `max` bytes (streamed; refused beyond). */
async function readCapped(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) throw new SyncClientError("too-large", `answer larger than ${max} bytes`);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new SyncClientError("too-large", `answer larger than ${max} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Status codes worth a retry of an idempotent call. */
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

export interface SyncClientOptions {
  baseUrl: string;
  token: string;
  info: SyncClientInfo;
  fetchImpl?: typeof fetch;
  /** Test seam: no real waiting between retries. */
  sleepImpl?: (ms: number) => Promise<void>;
  /** Test seam: the idle timeout of a rating-list stream (default `STREAM_IDLE_TIMEOUT_MS`). */
  streamIdleTimeoutMs?: number;
}

interface RequestOptions<T> {
  body?: unknown;
  schema: z.ZodType<T>;
  idempotent?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
}

/** The server's sync version (3a's wire format). */
export const serverVersionSchema = z.object({ backupVersion: z.string(), migrationHead: z.string() });

const id = z.string().regex(/^[a-z0-9]{20,40}$/);

export const serverInfoSchema = z.object({
  account: z.object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable(), role: z.string() }),
  canManageTournaments: z.boolean(),
  serverVersion: serverVersionSchema,
  release: z.object({ version: z.string(), downloadUrl: z.string() }).nullable(),
  checkouts: z.array(
    z.object({
      kind: z.enum(["tournament", "event"]),
      id,
      name: z.string(),
      device: z.string().nullable(),
      since: z.string().nullable(),
      syncRevision: z.number().int(),
    }),
  ),
});
export type ServerInfo = z.infer<typeof serverInfoSchema>;

const remoteTournamentSchema = z.object({
  id,
  name: z.string(),
  type: z.string(),
  status: z.string(),
  startDate: z.string().nullable().optional(),
  playerCount: z.number().int().optional(),
  isTestCopy: z.boolean().optional(),
  access: z.string().optional(),
});
export const tournamentListSchema = z.object({
  tournaments: z.array(remoteTournamentSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type RemoteTournamentList = z.infer<typeof tournamentListSchema>;

export const eventListSchema = z.object({
  items: z.array(
    z.object({ id, name: z.string(), location: z.string().nullable().optional(), dateFrom: z.string().nullable().optional(), tournamentCount: z.number().int() }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type RemoteEventList = z.infer<typeof eventListSchema>;

/** A payload is checked strictly by the importer (`syncPayloadSchema`); here only its outline. */
const payloadOutline = z.record(z.string(), z.unknown());
/** Team leagues, Phase 4: the explained notices of the server's lineup re-check after a push. */
const lineupNoticesSchema = z
  .array(
    z.object({
      code: z.string(),
      matchId: z.string(),
      roundNumber: z.number().int(),
      side: z.enum(["home", "away"]),
      team: z.string(),
      boards: z.array(z.number().int()),
      players: z.array(z.string()),
    }),
  )
  .optional();
const registrationRows = z.array(z.record(z.string(), z.unknown()));

export const checkoutAnswerSchema = z.object({ payload: payloadOutline, syncRevision: z.number().int(), serverVersion: serverVersionSchema.optional() });
export const pushAnswerSchema = z.object({
  syncRevision: z.number().int(),
  registrations: registrationRows,
  teamRegistrations: registrationRows,
  checkedIn: z.boolean(),
  // Team leagues, Phase 4: the lineup notices of the server's re-check.
  lineupNotices: lineupNoticesSchema,
});
export type PushAnswerWire = z.infer<typeof pushAnswerSchema>;
export const statusSchema = z.object({
  checkedOut: z.boolean(),
  holder: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
  device: z.string().nullable(),
  since: z.string().nullable(),
  lastPushAt: z.string().nullable(),
  syncRevision: z.number().int(),
});
export type RemoteStatus = z.infer<typeof statusSchema>;
export const uploadAnswerSchema = z.object({ tournamentId: id, payload: payloadOutline, syncRevision: z.number().int(), idsKept: z.boolean() });

export const eventCheckoutAnswerSchema = z.object({ payload: payloadOutline, syncRevision: z.number().int() });
export const eventPushAnswerSchema = z.object({
  syncRevision: z.number().int(),
  tournaments: z.record(z.string(), z.object({ registrations: registrationRows, teamRegistrations: registrationRows, lineupNotices: lineupNoticesSchema })),
  checkedIn: z.boolean(),
});
export type EventPushAnswerWire = z.infer<typeof eventPushAnswerSchema>;

export const ratingListsSchema = z.object({ lists: z.array(remoteListSchema) });
export type RemoteRatingList = z.infer<typeof ratingListsSchema>["lists"][number];

/** The client's versions + installation, as every body carries them. */
export interface ClientVersions {
  backupVersion: string;
  migrationHead: string;
}

export class SyncClient {
  readonly baseUrl: string;
  private readonly token: string;
  private readonly info: SyncClientInfo;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly streamIdleTimeoutMs: number;

  constructor(opts: SyncClientOptions) {
    this.baseUrl = normalizeServerUrl(opts.baseUrl);
    this.token = opts.token;
    this.info = opts.info;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleepImpl = opts.sleepImpl ?? sleep;
    this.streamIdleTimeoutMs = opts.streamIdleTimeoutMs ?? STREAM_IDLE_TIMEOUT_MS;
  }

  /** The `client` object of a body (3a's `syncClientSchema` + the installation). */
  clientBody(versions: ClientVersions) {
    return { ...versions, appVersion: this.info.appVersion, installationId: this.info.installationId, os: this.info.os };
  }

  private headers(hasBody: boolean, gzip: boolean): Record<string, string> {
    return {
      authorization: `Bearer ${this.token}`,
      accept: "application/json",
      "x-openpairing-installation": this.info.installationId,
      "x-openpairing-app-version": this.info.appVersion,
      "x-openpairing-os": this.info.os,
      ...(hasBody ? { "content-type": "application/json" } : {}),
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    };
  }

  /**
   * One HTTP exchange, redirects handled; the raw Response (body unread).
   * `timeoutMs` bounds the wait for the answer's headers; `signal` (optional)
   * aborts the exchange at any time, also while its body is being read.
   */
  async raw(method: string, path: string, init: { body?: unknown; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Response> {
    const json = init.body === undefined ? undefined : JSON.stringify(init.body);
    const gzip = json !== undefined && Buffer.byteLength(json) >= GZIP_MIN_BYTES;
    const body = json === undefined ? undefined : gzip ? gzipSync(json) : json;
    let url = new URL(`${this.baseUrl}${path}`);
    const origin = url.origin;
    for (let hop = 0; ; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      const onOuterAbort = () => controller.abort();
      if (init.signal?.aborted) controller.abort();
      else init.signal?.addEventListener("abort", onOuterAbort, { once: true });
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method,
          headers: this.headers(body !== undefined, gzip),
          body: body as BodyInit | undefined,
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (err) {
        init.signal?.removeEventListener("abort", onOuterAbort);
        if (controller.signal.aborted) throw new SyncClientError("timeout", `no answer within ${init.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`);
        throw new SyncClientError("network", (err as Error)?.message ?? "network error");
      } finally {
        clearTimeout(timer);
      }
      if (res.status < 300 || res.status >= 400) return res;
      init.signal?.removeEventListener("abort", onOuterAbort);
      // A redirect's own body is never read: release its connection.
      await res.body?.cancel().catch(() => undefined);
      const location = res.headers.get("location");
      const next = location ? new URL(location, url) : null;
      if (!next || next.origin !== origin || hop >= MAX_REDIRECTS || (method !== "GET" && res.status !== 307 && res.status !== 308)) {
        throw new SyncClientError("redirect", `redirect to ${next ? next.origin : "nowhere"} refused`);
      }
      url = next;
    }
  }

  /** A JSON exchange: validated answer, or `SyncClientError`; idempotent calls retried. */
  async request<T>(method: string, path: string, opts: RequestOptions<T>): Promise<T> {
    const attempts = opts.idempotent ? RETRY_DELAYS_MS.length + 1 : 1;
    let lastError: SyncClientError | null = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await this.sleepImpl(RETRY_DELAYS_MS[attempt - 1]);
      try {
        return await this.once(method, path, opts);
      } catch (err) {
        if (!(err instanceof SyncClientError)) throw err;
        lastError = err;
        const retryable =
          err.kind === "network" || err.kind === "timeout" || (err.kind === "http" && RETRYABLE.has(err.details.status ?? 0) && !err.code);
        if (!retryable) throw err;
      }
    }
    throw lastError as SyncClientError;
  }

  private async once<T>(method: string, path: string, opts: RequestOptions<T>): Promise<T> {
    // The time limit covers the whole exchange, the answer's body included
    // (finding 79): a body that stalls or breaks off ends as a timeout /
    // network error the retry above understands, never as a hang or a bare
    // TypeError.
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const exchange = new AbortController();
    const timer = setTimeout(() => exchange.abort(), timeoutMs);
    let res: Response;
    let text: string;
    try {
      res = await this.raw(method, path, { body: opts.body, timeoutMs, signal: exchange.signal });
      text = await readCapped(res, opts.maxBytes ?? SMALL_ANSWER_MAX_BYTES);
    } catch (err) {
      if (err instanceof SyncClientError) throw err;
      if (exchange.signal.aborted) throw new SyncClientError("timeout", `no complete answer within ${timeoutMs} ms`);
      throw new SyncClientError("network", (err as Error)?.message ?? "answer broken off");
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (res.ok) throw new SyncClientError("invalid-response", `answer of ${method} ${path} is not JSON`);
      }
    }
    if (!res.ok) {
      const r = refusalOf(parsed);
      throw new SyncClientError("http", `${method} ${path} answered ${res.status}${r.code ? ` ${r.code}` : ""}`, {
        status: res.status,
        code: r.code,
        serverMessage: r.error,
        body: parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined,
      });
    }
    const valid = opts.schema.safeParse(parsed);
    if (!valid.success) throw new SyncClientError("invalid-response", `answer of ${method} ${path} has an unexpected shape`);
    return valid.data;
  }

  // ── the calls ──────────────────────────────────────────────────────────

  serverInfo(): Promise<ServerInfo> {
    return this.request("GET", "/api/offline/server", { schema: serverInfoSchema, idempotent: true });
  }

  listTournaments(q: { page: number; pageSize: number; search?: string }): Promise<RemoteTournamentList> {
    const p = new URLSearchParams({ scope: "mine", page: String(q.page), pageSize: String(q.pageSize) });
    if (q.search) p.set("q", q.search);
    return this.request("GET", `/api/tournaments?${p}`, { schema: tournamentListSchema, idempotent: true });
  }

  listEvents(q: { page: number; pageSize: number; search?: string }): Promise<RemoteEventList> {
    const p = new URLSearchParams({ page: String(q.page), pageSize: String(q.pageSize) });
    if (q.search) p.set("q", q.search);
    return this.request("GET", `/api/events?${p}`, { schema: eventListSchema, idempotent: true });
  }

  status(kind: "tournament" | "event", remoteId: string): Promise<RemoteStatus> {
    return this.request("GET", `${unitPath(kind, remoteId)}/offline/status`, { schema: statusSchema, idempotent: true });
  }

  /** Not idempotent: a repetition answers ALREADY_CHECKED_OUT (recover with `payload`). */
  checkout(kind: "tournament" | "event", remoteId: string, device: string, versions: ClientVersions) {
    const schema = kind === "tournament" ? checkoutAnswerSchema : eventCheckoutAnswerSchema;
    return this.request("POST", `${unitPath(kind, remoteId)}/offline/checkout`, {
      body: { device, client: this.clientBody(versions) },
      schema,
      timeoutMs: PAYLOAD_TIMEOUT_MS,
      maxBytes: PAYLOAD_ANSWER_MAX_BYTES,
    });
  }

  /** The payload of an own open checkout again (the crash between the checkout and the local import). */
  payload(kind: "tournament" | "event", remoteId: string) {
    return this.request("GET", `${unitPath(kind, remoteId)}/offline/payload`, {
      schema: checkoutAnswerSchema,
      idempotent: true,
      timeoutMs: PAYLOAD_TIMEOUT_MS,
      maxBytes: PAYLOAD_ANSWER_MAX_BYTES,
    });
  }

  /** Idempotent by `pushId`: a retry after a lost answer gets the stored answer (3a). */
  push(remoteId: string, body: { payload: unknown; baseRevision: number; pushId: string; versions: ClientVersions; checkin: boolean }) {
    return this.request("POST", `/api/tournaments/${remoteId}/offline/${body.checkin ? "checkin" : "push"}`, {
      body: { payload: body.payload, baseRevision: body.baseRevision, pushId: body.pushId, client: this.clientBody(body.versions) },
      schema: pushAnswerSchema,
      idempotent: true,
      timeoutMs: PAYLOAD_TIMEOUT_MS,
    });
  }

  pushEvent(remoteId: string, body: { payload: unknown; baseRevision: number; pushId: string; versions: ClientVersions; checkin: boolean }) {
    return this.request("POST", `/api/events/${remoteId}/offline/${body.checkin ? "checkin" : "push"}`, {
      body: { payload: body.payload, baseRevision: body.baseRevision, pushId: body.pushId, client: this.clientBody(body.versions) },
      schema: eventPushAnswerSchema,
      idempotent: true,
      timeoutMs: PAYLOAD_TIMEOUT_MS,
    });
  }

  /** A tournament made on this laptop goes up as a new one, checked out to this device. Not idempotent (a repeat: SYNC_ID_COLLISION / held here). */
  upload(body: { payload: unknown; device: string; newIds: boolean; versions: ClientVersions }) {
    return this.request("POST", "/api/offline/tournaments", {
      body: { payload: body.payload, device: body.device, newIds: body.newIds, client: this.clientBody(body.versions) },
      schema: uploadAnswerSchema,
      timeoutMs: PAYLOAD_TIMEOUT_MS,
      maxBytes: PAYLOAD_ANSWER_MAX_BYTES,
    });
  }

  ratingLists() {
    return this.request("GET", "/api/offline/rating-lists", { schema: ratingListsSchema, idempotent: true });
  }

  /**
   * The raw stream of a rating list (NDJSON, gzip on the wire), from `after`
   * (the last entry id received). The answer's body is guarded (finding 79):
   * no byte for `streamIdleTimeoutMs` → the exchange is aborted and the body
   * errors with `SyncClientError("timeout")`; cancelling the body (what the
   * caller does on every early exit) aborts the exchange, so no connection is
   * left half-read.
   */
  async ratingListStream(listId: string, after: string | null): Promise<Response> {
    const q = after ? `?after=${encodeURIComponent(after)}` : "";
    const exchange = new AbortController();
    const res = await this.raw("GET", `/api/offline/rating-lists/${listId}/download${q}`, { timeoutMs: PAYLOAD_TIMEOUT_MS, signal: exchange.signal });
    if (res.ok && res.body) {
      return new Response(idleGuardedBody(res.body, this.streamIdleTimeoutMs, exchange), { status: res.status, headers: res.headers });
    }
    if (!res.ok) {
      const text = await readCapped(res, SMALL_ANSWER_MAX_BYTES).catch(() => "");
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      const r = refusalOf(body);
      throw new SyncClientError("http", `rating list download answered ${res.status}`, { status: res.status, code: r.code, serverMessage: r.error });
    }
    return res;
  }
}

/**
 * `body` with an idle watchdog: a read that waits longer than `idleMs` aborts
 * `exchange` (the fetch: its connection closes) and errors the returned
 * stream with `SyncClientError("timeout")`. Cancelling the returned stream
 * cancels `body` and aborts `exchange`. Every promise is settled here, so no
 * rejection is left unhandled whichever side stops first.
 */
export function idleGuardedBody(body: ReadableStream<Uint8Array>, idleMs: number, exchange: AbortController): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const idle = new Promise<"idle">((resolve) => {
        timer = setTimeout(() => resolve("idle"), idleMs);
      });
      const read = reader.read();
      // The read may settle after the race (an abort makes it reject): never unhandled.
      read.catch(() => undefined);
      try {
        const winner = await Promise.race([read, idle]);
        if (winner === "idle") {
          exchange.abort();
          await reader.cancel().catch(() => undefined);
          controller.error(new SyncClientError("timeout", `no data for ${idleMs} ms`));
          return;
        }
        if (winner.done) controller.close();
        else controller.enqueue(winner.value);
      } catch (err) {
        exchange.abort();
        controller.error(err instanceof SyncClientError ? err : new SyncClientError("network", (err as Error)?.message ?? "stream broken"));
      } finally {
        clearTimeout(timer);
      }
    },
    async cancel(reason) {
      exchange.abort();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}

function unitPath(kind: "tournament" | "event", remoteId: string): string {
  return kind === "tournament" ? `/api/tournaments/${remoteId}` : `/api/events/${remoteId}`;
}

/**
 * A `SyncClientError` as the code the UI translates (`offlineBinary.errors.<code>`)
 * plus the server's own explanation when it sent one.
 */
export function describeSyncError(err: unknown): { code: string; serverMessage: string | null; status: number | null } {
  if (!(err instanceof SyncClientError)) return { code: "INTERNAL", serverMessage: null, status: null };
  if (err.kind === "http") {
    const status = err.details.status ?? 0;
    const code =
      err.code ??
      (status === 401 ? "TOKEN_INVALID" : status === 403 ? "FORBIDDEN" : status === 404 ? "SYNC_DISABLED" : status === 429 ? "RATE_LIMITED" : status === 400 || status === 413 || status === 422 ? "PAYLOAD_INVALID" : "SERVER_ERROR");
    return { code, serverMessage: err.details.serverMessage ?? null, status };
  }
  const map: Record<Exclude<SyncErrorKind, "http">, string> = {
    "insecure-url": "INSECURE_URL",
    network: "NETWORK",
    timeout: "TIMEOUT",
    redirect: "REDIRECT",
    "too-large": "TOO_LARGE",
    "invalid-response": "INVALID_RESPONSE",
  };
  return { code: map[err.kind], serverMessage: null, status: null };
}
