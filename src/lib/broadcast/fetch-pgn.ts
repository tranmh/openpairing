// Guarded fetch for polled PGN URLs.
//
// SSRF stance (documented trade-off, see docs/plans/live-game-broadcast.md):
// RFC-1918 / loopback hosts stay ALLOWED because venue-LAN LiveChess servers
// are a primary use case. We reject credentials-in-URL, non-http(s) schemes,
// and link-local/metadata ranges. Hardened deployments can restrict hosts via
// the BROADCAST_URL_ALLOWLIST env (comma-separated; ".example.com" entries
// match subdomains). Hostname checks only — DNS rebinding is out of scope.

export const PGN_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const PGN_FETCH_TIMEOUT_MS = 10_000;

export type BroadcastFetchCode =
  | "INVALID_URL"
  | "BLOCKED_URL"
  | "TIMEOUT"
  | "TOO_LARGE"
  | "HTTP_ERROR"
  | "NETWORK";

export class BroadcastFetchError extends Error {
  constructor(
    public readonly code: BroadcastFetchCode,
    message: string,
  ) {
    super(message);
    this.name = "BroadcastFetchError";
  }
}

/**
 * Validate a broadcast source URL, throwing BroadcastFetchError when it must
 * not be polled. Returns the parsed URL. `allowlist` defaults to the
 * BROADCAST_URL_ALLOWLIST env var; an empty/unset allowlist allows all hosts
 * that pass the baseline guard.
 */
export function assertAllowedBroadcastUrl(rawUrl: string, allowlist?: string[]): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new BroadcastFetchError("INVALID_URL", `not a valid URL: ${rawUrl}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BroadcastFetchError("BLOCKED_URL", `scheme not allowed: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new BroadcastFetchError("BLOCKED_URL", "credentials in URL are not allowed");
  }
  if (isLinkLocalHost(url.hostname)) {
    throw new BroadcastFetchError("BLOCKED_URL", `link-local/metadata host blocked: ${url.hostname}`);
  }

  const list = allowlist ?? envAllowlist();
  if (list.length > 0 && !hostMatchesAllowlist(url.hostname, list)) {
    throw new BroadcastFetchError("BLOCKED_URL", `host not in BROADCAST_URL_ALLOWLIST: ${url.hostname}`);
  }

  return url;
}

function envAllowlist(): string[] {
  return (process.env.BROADCAST_URL_ALLOWLIST ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function hostMatchesAllowlist(hostname: string, allowlist: string[]): boolean {
  const host = hostname.toLowerCase();
  return allowlist.some((entry) =>
    entry.startsWith(".") ? host === entry.slice(1) || host.endsWith(entry) : host === entry,
  );
}

function isLinkLocalHost(hostname: string): boolean {
  // IPv4 169.254.0.0/16 (includes cloud metadata 169.254.169.254).
  const v4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return v4[1] === "169" && v4[2] === "254";
  // IPv6 literals arrive bracket-stripped from URL.hostname on Node ≥ 20,
  // but tolerate brackets anyway. fe80::/10 → fe8x..febx.
  const v6 = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (/^fe[89ab]/.test(v6)) return true;
  // GCP metadata hostname.
  return v6 === "metadata.google.internal";
}

export interface FetchPgnOptions {
  /** Value for the If-Modified-Since request header (from the previous poll). */
  ifModifiedSince?: string | null;
  timeoutMs?: number;
  maxBytes?: number;
  allowlist?: string[];
  /** Injection point for tests. */
  fetchImpl?: typeof fetch;
}

export type FetchPgnResult =
  | { status: "ok"; text: string; lastModified: string | null }
  | { status: "not-modified" };

export async function fetchPgn(rawUrl: string, options: FetchPgnOptions = {}): Promise<FetchPgnResult> {
  const url = assertAllowedBroadcastUrl(rawUrl, options.allowlist);
  const timeoutMs = options.timeoutMs ?? PGN_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? PGN_FETCH_MAX_BYTES;
  const fetchImpl = options.fetchImpl ?? fetch;

  const headers: Record<string, string> = { Accept: "application/x-chess-pgn, text/plain, */*" };
  if (options.ifModifiedSince) headers["If-Modified-Since"] = options.ifModifiedSince;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new BroadcastFetchError("TIMEOUT", `no response within ${timeoutMs} ms`);
    }
    throw new BroadcastFetchError("NETWORK", err instanceof Error ? err.message : String(err));
  }

  if (response.status === 304) return { status: "not-modified" };
  if (!response.ok) {
    throw new BroadcastFetchError("HTTP_ERROR", `HTTP ${response.status} from ${url.hostname}`);
  }

  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BroadcastFetchError("TOO_LARGE", `content-length ${declared} exceeds cap ${maxBytes}`);
  }

  const text = await readBodyCapped(response, maxBytes);
  return { status: "ok", text, lastModified: response.headers.get("last-modified") };
}

async function readBodyCapped(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BroadcastFetchError("TOO_LARGE", `response exceeded cap ${maxBytes}`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}
