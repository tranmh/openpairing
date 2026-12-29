// Server-sent event streams of the API routes (online play,
// docs/plans/online-play.md, "Transport"). One place for the plumbing every
// stream needs: the headers, the `event:` / `data:` framing, a comment
// heartbeat (proxies such as Cloudflare cut idle streams), and one clean-up
// that runs once, whether the client went away (`request.signal` abort) or
// the stream was cancelled.

/** A comment line every 25 s keeps the stream alive behind proxies. */
export const SSE_HEARTBEAT_MS = 25_000;

export const SSE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
});

/** Sends one event. A send after the stream closed does nothing (never throws). */
export type SseSend = (event: string, data: unknown) => void;

/**
 * An SSE response. `open` runs once when the stream starts: it sends the
 * initial events, subscribes, and returns its unsubscribe function, which
 * runs exactly once when the stream ends (abort, cancel, or a failed write).
 * `end` (optional to use) ends the stream from the server side — e.g. when
 * the identity that opened it is gone (finding 91); the unsubscribe runs.
 */
export function sseStream(
  request: Pick<Request, "signal">,
  open: (send: SseSend, end: () => void) => () => void,
  options: { heartbeatMs?: number } = {},
): Response {
  const encoder = new TextEncoder();
  const heartbeatMs = options.heartbeatMs ?? SSE_HEARTBEAT_MS;
  let close: () => void = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      let timer: ReturnType<typeof setInterval> | null = null;
      const signal = request.signal;

      close = () => {
        if (closed) return;
        closed = true;
        if (timer) clearInterval(timer);
        signal?.removeEventListener("abort", close);
        const off = unsubscribe;
        unsubscribe = null;
        off?.();
        try {
          controller.close();
        } catch {
          // Already closed or errored by the runtime.
        }
      };

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // The client is gone: a write must never throw out of a hub listener.
          close();
        }
      };

      if (signal?.aborted) {
        close();
        return;
      }
      signal?.addEventListener("abort", close, { once: true });

      const send: SseSend = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      let off: () => void;
      try {
        off = open(send, () => close());
      } catch (err) {
        close();
        throw err;
      }
      // A write inside `open` may already have closed the stream.
      if (closed) {
        off();
        return;
      }
      unsubscribe = off;
      timer = setInterval(() => write(": ping\n\n"), heartbeatMs);
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, { headers: { ...SSE_HEADERS } });
}
