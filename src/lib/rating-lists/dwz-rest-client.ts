/**
 * HTTP client for the DSB Wertungsportal REST interface (REST-Schnittstelle
 * des Wertungsportals).
 *
 * Since the DSB's 2026-06 announcement the DWZ-Liste API (persons / clubs /
 * federations / download) is PUBLIC — requests are anonymous, no OAuth2.
 * The former client-credentials flow (token cache, refresh grants, 401
 * re-auth retry) was removed with it; this is now a thin wrapper around
 * `fetch` that contributes base-URL resolution, per-request timeouts, and
 * uniform error handling.
 *
 *   https://www.schachbund.de/rest-schnittstelle-des-wertungsportals.html
 *   https://schachde-apps.liga.nu/dsbwertungsportal/apidocs/resource_DWZListeREST.html
 *   (Test/Demo host: schachde-appsdemo.liga.nu)
 */

import { downloadWithRetry } from "./download-with-retry";

const DEFAULT_TIMEOUT_MS = 30_000;
/**
 * The full-list ZIP export is tens of MB — allow much more time than a JSON
 * call. The Live full-federation list (all members, incl. unrated) is larger
 * than the demo, so this is generous to avoid aborting the production sync.
 */
const DOWNLOAD_TIMEOUT_MS = 300_000;

/**
 * The DSB Wertungsportal's CDN (Varnish) intermittently cancels the response
 * stream mid-body when serving an uncached object (`x-cache: MISS`) — the
 * headers/200 arrive, then the backend connection drops, which undici surfaces
 * as `TypeError: terminated`. Observed failure rate on a cold MISS is ~50%, but
 * the first MISS warms the 15-minute cache, so a handful of retries makes the
 * scheduled sync reliable.
 */
const DOWNLOAD_MAX_ATTEMPTS = 4;
const DOWNLOAD_RETRY_DELAY_MS = 2_000;

export interface DwzRestClientConfig {
  /** Base URL for API calls, e.g. "https://wp.example.de/api". No trailing slash. */
  apiBaseUrl: string;
  /** Injectable fetch (defaults to global fetch) — for tests. */
  fetchFn?: typeof fetch;
  /** Per-request timeout in ms (JSON calls). */
  timeoutMs?: number;
  /** Per-request timeout in ms (binary downloads, e.g. the ZIP export). */
  downloadTimeoutMs?: number;
  /** Max attempts for a binary download before giving up (transient drops). */
  downloadMaxAttempts?: number;
  /** Base backoff between download retries in ms (linear: delay * attempt). */
  retryDelayMs?: number;
}

export interface DwzApiResponse<T = unknown> {
  status: number;
  body: T;
}

export class DwzRestClient {
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly downloadTimeoutMs: number;
  private readonly downloadMaxAttempts: number;
  private readonly retryDelayMs: number;

  constructor(config: DwzRestClientConfig) {
    this.apiBaseUrl = config.apiBaseUrl.replace(/\/+$/, "");
    this.fetchFn = config.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.downloadTimeoutMs = config.downloadTimeoutMs ?? DOWNLOAD_TIMEOUT_MS;
    this.downloadMaxAttempts =
      config.downloadMaxAttempts ?? DOWNLOAD_MAX_ATTEMPTS;
    this.retryDelayMs = config.retryDelayMs ?? DOWNLOAD_RETRY_DELAY_MS;
  }

  private buildUrl(pathOrUrl: string): string {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    return `${this.apiBaseUrl}/${pathOrUrl.replace(/^\/+/, "")}`;
  }

  /** Anonymous JSON GET returning status + parsed body. */
  async callApi<T = unknown>(pathOrUrl: string): Promise<DwzApiResponse<T>> {
    const res = await this.fetchFn(this.buildUrl(pathOrUrl), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    let parsed: unknown;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed as T };
  }

  /** Convenience GET that throws on any non-2xx status. */
  async getJson<T = unknown>(pathOrUrl: string): Promise<T> {
    const res = await this.callApi<T>(pathOrUrl);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(
        `[DWZ REST] GET ${pathOrUrl} failed: HTTP ${res.status}`,
      );
    }
    return res.body;
  }

  /**
   * Anonymous binary download (e.g. the DWZ list ZIP export). Throws on any
   * non-2xx status.
   *
   * A dropped stream (the portal's CDN cancelling mid-body — see
   * DOWNLOAD_MAX_ATTEMPTS) is retried with linear backoff; a non-2xx status is
   * a definitive server answer and is thrown immediately without retrying.
   */
  async downloadZip(pathOrUrl: string): Promise<Buffer> {
    return downloadWithRetry(this.buildUrl(pathOrUrl), {
      label: `[DWZ REST] GET ${pathOrUrl}`,
      fetchFn: this.fetchFn,
      headers: { Accept: "application/zip" },
      timeoutMs: this.downloadTimeoutMs,
      maxAttempts: this.downloadMaxAttempts,
      retryDelayMs: this.retryDelayMs,
    });
  }
}
