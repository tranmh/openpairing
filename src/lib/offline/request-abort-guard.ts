import { IncomingMessage } from "node:http";

/**
 * Finding 79: a request the client aborts must not crash or destabilise the
 * offline server through an `uncaughtException`.
 *
 * The cause is in Next.js (16.x, `next/dist/server/body-streams.js`). When
 * the proxy (`src/proxy.ts`) runs for a request with a body (every method but
 * GET / HEAD), Next buffers the body into a PassThrough for the proxy and,
 * after it, `finalize()` → `replaceRequestBody(req, passThrough)` copies every
 * enumerable property of that PassThrough onto the request: its `_events`
 * (the request loses its own `error` listeners, among them the no-op Next
 * itself adds), its `_readableState` and a bound `destroy`. When the client
 * then closes the connection before the answer is complete, Node's HTTP
 * server calls `req.destroy(new Error("aborted"))` (`abortIncoming`,
 * ECONNRESET); the replaced `destroy` emits `error` on a request that, unless
 * the route already read its whole body, now has no `error` listener — and
 * an `error` event without a listener is thrown: `⨯ uncaughtException: Error:
 * aborted`. A route that read its body is safe (the PassThrough ended and was
 * destroyed already); a slow route, one that answers without reading, or a
 * request the proxy itself refused, is not. Proven by
 * `__tests__/request-abort-guard.test.ts` against the installed Next.
 *
 * The guard: an accessor for `destroy` on `IncomingMessage.prototype`. Node
 * never assigns `destroy` on a request; Next's `replaceRequestBody` does
 * (`base[key] = v`), which now lands in the setter, which wraps the bound
 * function: a destroy with an error on a request without an `error` listener
 * gets a one-shot listener first. Nothing else changes: the request is still
 * destroyed, the route still sees its body stream end with the error, a
 * request with listeners is untouched, and a request Next did not touch
 * still uses `Readable.prototype.destroy` unchanged.
 *
 * Installed by the offline start-up only (isolation: the hosted server is
 * not changed by this phase; the same Next behaviour exists there — see the
 * plan's findings table, finding 79).
 */

const INSTALLED = Symbol.for("openpairing.requestAbortGuard");
const REPLACED = Symbol("openpairing.replacedDestroy");

type Destroy = (this: IncomingMessage, error?: Error, cb?: (err: Error | null) => void) => IncomingMessage;
type Guarded = IncomingMessage & { [REPLACED]?: Destroy };

/** Called for each error the guard kept from becoming an uncaught exception (test seam / logging). */
export type AbortObserver = (req: IncomingMessage, error: Error) => void;

let observer: AbortObserver | null = null;

export function installRequestAbortGuard(onAbort?: AbortObserver): void {
  observer = onAbort ?? null;
  const proto = IncomingMessage.prototype as unknown as Record<PropertyKey, unknown>;
  if (proto[INSTALLED]) return;
  const inherited = (proto.destroy ?? Object.getPrototypeOf(IncomingMessage.prototype).destroy) as Destroy;
  Object.defineProperty(IncomingMessage.prototype, "destroy", {
    configurable: true,
    enumerable: false,
    get(this: Guarded): Destroy {
      return this[REPLACED] ?? inherited;
    },
    set(this: Guarded, replacement: Destroy) {
      const guarded: Destroy = function (this: IncomingMessage, error, cb) {
        if (error && this.listenerCount("error") === 0) {
          this.once("error", (e: Error) => observer?.(this, e));
        }
        return replacement.call(this, error, cb);
      };
      Object.defineProperty(this, REPLACED, { value: guarded, configurable: true, writable: true, enumerable: false });
    },
  });
  Object.defineProperty(IncomingMessage.prototype, INSTALLED, { value: true });
}
