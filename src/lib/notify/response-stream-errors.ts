/**
 * Classifier for "benign" response-stream errors — failures that mean the
 * client went away while we were still streaming the response body, not that
 * the server did anything wrong.
 *
 * Background: streamed routes (notably the `next/og` `ImageResponse` OG-image
 * endpoints under `/api/og/*`) are fetched by link-preview crawlers
 * (WhatsApp / Telegram / Slack / Discord / Twitter / facebookexternalhit …)
 * that frequently disconnect mid-stream. Next.js already swallows the *clean*
 * disconnect: `createAbortController(res)` aborts the pipe with a
 * `ResponseAborted` error which `isAbortError` recognises, so nothing is
 * thrown. But there is a race — if a `res.write(chunk)` is in flight when the
 * socket resets (ECONNRESET / EPIPE), `res.write` throws synchronously and
 * Next wraps it as:
 *
 *   E180 "failed to pipe response"   (cause →)
 *   E321 "failed to write chunk to response"   (cause →)
 *   ERR_STREAM_DESTROYED / ECONNRESET / EPIPE / "write after end"
 *
 * That top-level E180 is a plain `Error` (name "Error"), so `isAbortError`
 * misses it and Next rethrows into `onRequestError`, where it looks like an
 * HTTP 5xx. These are not real 5xx: the client hung up. We detect them by
 * walking the `cause` chain so we can skip the admin alert while still
 * surfacing any genuine render failure (an E180 whose cause is a real bug,
 * e.g. a TypeError from satori, is NOT matched here and still alerts).
 */

/** Node socket/stream error codes that mean the peer went away mid-write. */
const BENIGN_STREAM_CODES = new Set([
  "ERR_STREAM_PREMATURE_CLOSE",
  "ERR_STREAM_DESTROYED",
  "ERR_STREAM_WRITE_AFTER_END",
  "ECONNRESET",
  "EPIPE",
  "ECONNABORTED",
]);

/** Error names that Next / the platform use for a client-initiated abort. */
const BENIGN_ERROR_NAMES = new Set(["AbortError", "ResponseAborted", "ConnectionClosed"]);

/**
 * Next.js `__NEXT_ERROR_CODE` values that are, on their own, proof the socket
 * went away. E321 ("failed to write chunk to response") is only ever thrown
 * when `res.write` fails, i.e. the connection is gone. E180 ("failed to pipe
 * response") is intentionally NOT in this set — it wraps both benign and
 * genuine causes, so we discriminate via its `cause`.
 */
const BENIGN_NEXT_CODES = new Set(["E321"]);

const BENIGN_MESSAGE_RE =
  /\b(aborted|premature close|socket hang ?up|write after end|EPIPE|ECONNRESET|ECONNABORTED|failed to write chunk to response|The stream was destroyed|Response body object should not be disturbed)\b/i;

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  cause?: unknown;
  __NEXT_ERROR_CODE?: unknown;
}

/**
 * True when `error` (or anything in its `cause` chain) indicates the client
 * disconnected while the response was still streaming. Such errors should not
 * be reported as server 5xx.
 */
export function isBenignResponseStreamError(error: unknown): boolean {
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const e = current as ErrorLike;

    if (typeof e.name === "string" && BENIGN_ERROR_NAMES.has(e.name)) return true;
    if (typeof e.code === "string" && BENIGN_STREAM_CODES.has(e.code)) return true;
    if (typeof e.__NEXT_ERROR_CODE === "string" && BENIGN_NEXT_CODES.has(e.__NEXT_ERROR_CODE)) {
      return true;
    }
    if (typeof e.message === "string" && BENIGN_MESSAGE_RE.test(e.message)) return true;

    current = e.cause;
  }

  return false;
}
