// Guarded fetch for ingesting tournaments from external URLs.
//
// SSRF stance: UNLIKE the broadcast PGN fetch (src/lib/broadcast/fetch-pgn.ts),
// which deliberately allows RFC-1918 / loopback hosts because venue-LAN
// LiveChess servers are a primary use case, ingest pulls PUBLIC tournament URLs
// off the internet. So we block loopback, private, and link-local/metadata
// ranges outright. Hardened deployments can further restrict hosts via the
// INGEST_URL_ALLOWLIST env (comma-separated; ".example.com" matches subdomains).
// Hostname checks only — DNS rebinding is out of scope, same caveat as broadcast.

import { decodeTrfBytes } from "@/lib/trf/decode-text";

export const INGEST_FETCH_MAX_BYTES = 8 * 1024 * 1024;
export const INGEST_FETCH_TIMEOUT_MS = 15_000;

export type IngestFetchCode =
  | "INVALID_URL"
  | "BLOCKED_URL"
  | "TIMEOUT"
  | "TOO_LARGE"
  | "HTTP_ERROR"
  | "NETWORK";

export class IngestFetchError extends Error {
  constructor(
    public readonly code: IngestFetchCode,
    message: string,
  ) {
    super(message);
    this.name = "IngestFetchError";
  }
}

/**
 * Validate an ingest source URL, throwing IngestFetchError when it must not be
 * fetched. Returns the parsed URL. `allowlist` defaults to the
 * INGEST_URL_ALLOWLIST env var; an empty/unset allowlist allows all hosts that
 * pass the baseline guard.
 */
export function assertAllowedIngestUrl(rawUrl: string, allowlist?: string[]): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new IngestFetchError("INVALID_URL", `not a valid URL: ${rawUrl}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new IngestFetchError("BLOCKED_URL", `scheme not allowed: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new IngestFetchError("BLOCKED_URL", "credentials in URL are not allowed");
  }
  if (isBlockedHost(url.hostname)) {
    throw new IngestFetchError("BLOCKED_URL", `private/loopback/link-local host blocked: ${url.hostname}`);
  }

  const list = allowlist ?? envAllowlist();
  if (list.length > 0 && !hostMatchesAllowlist(url.hostname, list)) {
    throw new IngestFetchError("BLOCKED_URL", `host not in INGEST_URL_ALLOWLIST: ${url.hostname}`);
  }

  return url;
}

function envAllowlist(): string[] {
  return (process.env.INGEST_URL_ALLOWLIST ?? "")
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

/** Blocks loopback, private (RFC-1918 / ULA), and link-local/metadata hosts. */
function isBlockedHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "metadata.google.internal") return true;

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 127) return true; // loopback 127.0.0.0/8
    if (a === 10) return true; // private 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // private 172.16.0.0/12
    if (a === 192 && b === 168) return true; // private 192.168.0.0/16
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
    if (a === 0) return true; // "this network"
    return false;
  }

  // IPv6 literals (bracket-stripped above).
  if (host === "::1" || host === "::") return true; // loopback / unspecified
  if (/^fe[89ab]/.test(host)) return true; // link-local fe80::/10
  if (/^f[cd]/.test(host)) return true; // unique-local fc00::/7
  // IPv4-mapped IPv6 (::ffff:127.0.0.1 etc.) — re-check the embedded v4.
  const mapped = host.match(/::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isBlockedHost(mapped[1]);

  return false;
}

export interface FetchTextOptions {
  timeoutMs?: number;
  maxBytes?: number;
  allowlist?: string[];
  accept?: string;
  /** Injection point for tests. */
  fetchImpl?: typeof fetch;
}

export interface FetchTextResult {
  text: string;
  contentType: string | null;
  lastModified: string | null;
}

/** Fetch a text payload (TRF, JSON, PGN) from an allowed URL with size + timeout caps. */
export async function fetchText(rawUrl: string, options: FetchTextOptions = {}): Promise<FetchTextResult> {
  const url = assertAllowedIngestUrl(rawUrl, options.allowlist);
  const timeoutMs = options.timeoutMs ?? INGEST_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? INGEST_FETCH_MAX_BYTES;
  const fetchImpl = options.fetchImpl ?? fetch;

  const headers: Record<string, string> = {
    Accept: options.accept ?? "text/plain, application/json, application/x-chess-pgn, */*",
  };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new IngestFetchError("TIMEOUT", `no response within ${timeoutMs} ms`);
    }
    throw new IngestFetchError("NETWORK", err instanceof Error ? err.message : String(err));
  }

  if (!response.ok) {
    throw new IngestFetchError("HTTP_ERROR", `HTTP ${response.status} from ${url.hostname}`);
  }

  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new IngestFetchError("TOO_LARGE", `content-length ${declared} exceeds cap ${maxBytes}`);
  }

  const text = await readBodyCapped(response, maxBytes);
  return {
    text,
    contentType: response.headers.get("content-type"),
    lastModified: response.headers.get("last-modified"),
  };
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
      throw new IngestFetchError("TOO_LARGE", `response exceeded cap ${maxBytes}`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // Every caller reads a TRF: Windows-1252 when the body is not valid UTF-8.
  return decodeTrfBytes(merged);
}
