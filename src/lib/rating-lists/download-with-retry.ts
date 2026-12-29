import { EnvHttpProxyAgent, type Dispatcher } from "undici";

/**
 * Shared hardened binary download for rating-list syncs (FIDE + DWZ).
 *
 * Grew out of DwzRestClient.downloadZip's retry loop after the 2026-08 prod
 * incident where ratings.fide.com firewalled our server IP: the bare fetch
 * surfaced only "TypeError: fetch failed", indistinguishable from a transient
 * drop. This helper classifies failures so the job log says what actually
 * happened, retries only what retrying can fix, and identifies us politely
 * via User-Agent (anonymous no-UA bulk downloads look like abuse to
 * fail2ban-style filters).
 */

export const RATING_SYNC_USER_AGENT =
  "OpenPairing2-RatingSync/1.0 (+https://openpairing.org)";

export type DownloadErrorKind = "http" | "connection" | "stream" | "other";

/** The connection itself never completed — firewall drop, refused, DNS. */
const CONNECTION_PATTERNS =
  /fetch failed|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT/i;

/** Connection succeeded but the body was cut off mid-transfer (CDN drops). */
const STREAM_PATTERNS = /terminated|ECONNRESET|premature close|UND_ERR_BODY/i;

function messageChain(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    parts.push(current.message);
    current = current.cause;
  }
  return parts.join(" | ");
}

export function classifyDownloadError(err: unknown): DownloadErrorKind {
  if (!(err instanceof Error)) return "other";
  if (/HTTP \d{3}/.test(err.message)) return "http";
  if (err.name === "TimeoutError" || err.name === "AbortError")
    return "connection";
  const chain = messageChain(err);
  if (CONNECTION_PATTERNS.test(chain)) return "connection";
  if (STREAM_PATTERNS.test(chain)) return "stream";
  return "other";
}

/**
 * Opt-in outbound proxy: returns a dispatcher only when the standard proxy
 * env variables are set, so the default behavior is byte-for-byte unchanged.
 * Lets prod route just these downloads around an IP block via HTTPS_PROXY.
 */
export function getEnvProxyDispatcher(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): EnvHttpProxyAgent | undefined {
  const httpProxy = env.HTTP_PROXY || env.http_proxy;
  const httpsProxy = env.HTTPS_PROXY || env.https_proxy;
  if (!httpProxy && !httpsProxy) return undefined;
  return new EnvHttpProxyAgent({
    httpProxy,
    httpsProxy,
    noProxy: env.NO_PROXY || env.no_proxy,
  });
}

export interface DownloadRetryOptions {
  /** Message prefix, e.g. "[FIDE Sync FIDE_STANDARD] Download". */
  label: string;
  /** Injectable fetch (defaults to global fetch) — for tests. */
  fetchFn?: typeof fetch;
  /** Merged over the default User-Agent header (caller wins on conflict). */
  headers?: Record<string, string>;
  /** Per-attempt timeout in ms. */
  timeoutMs?: number;
  /** Max attempts before giving up. */
  maxAttempts?: number;
  /** Base backoff between retries in ms (linear: delay * attempt). */
  retryDelayMs?: number;
  /** Explicit dispatcher override (tests); defaults to the env proxy, if any. */
  dispatcher?: Dispatcher;
}

// Node's fetch accepts a per-call undici dispatcher; lib.dom's RequestInit
// doesn't declare the field, so widen locally instead of pulling Node types.
type NodeRequestInit = RequestInit & { dispatcher?: Dispatcher };

const sleep = (ms: number) =>
  ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

/**
 * GET a binary resource with retry. Non-2xx statuses are definitive server
 * answers and throw immediately; connection/stream/unknown failures retry
 * with linear backoff. On exhaustion, connection-level failures get an
 * actionable message (a firewall block looks exactly like this) instead of
 * undici's bare "fetch failed".
 */
export async function downloadWithRetry(
  url: string,
  opts: DownloadRetryOptions,
): Promise<Buffer> {
  const fetchFn =
    opts.fetchFn ??
    ((input: RequestInfo | URL, init?: RequestInit) =>
      globalThis.fetch(input, init));
  const maxAttempts = opts.maxAttempts ?? 4;
  const retryDelayMs = opts.retryDelayMs ?? 2_000;
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const headers = { "User-Agent": RATING_SYNC_USER_AGENT, ...opts.headers };
  const ownDispatcher = opts.dispatcher ? undefined : getEnvProxyDispatcher();
  const dispatcher = opts.dispatcher ?? ownDispatcher;

  try {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const init: NodeRequestInit = {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        };
        if (dispatcher) init.dispatcher = dispatcher;
        const res = await fetchFn(url, init);
        if (!res.ok) {
          throw new Error(
            `${opts.label} failed: HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`,
          );
        }
        return Buffer.from(await res.arrayBuffer());
      } catch (error) {
        // HTTP errors are definitive — surface them without burning retries.
        if (classifyDownloadError(error) === "http") throw error;
        lastError = error;
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs * attempt);
        }
      }
    }
    const reason =
      lastError instanceof Error ? lastError.message : String(lastError);
    if (classifyDownloadError(lastError) === "connection") {
      throw new Error(
        `${opts.label} failed after ${maxAttempts} attempts: connection failed or timed out — ` +
          `the remote server may be blocking our IP (verify with: curl -v ${url} from the production host). ` +
          `Last error: ${reason}`,
        { cause: lastError },
      );
    }
    throw new Error(
      `${opts.label} failed after ${maxAttempts} attempts: ${reason}`,
      { cause: lastError },
    );
  } finally {
    // Only close what we constructed; a caller-supplied dispatcher is theirs.
    if (ownDispatcher) void ownDispatcher.close();
  }
}
