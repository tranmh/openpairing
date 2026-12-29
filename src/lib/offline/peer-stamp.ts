/**
 * The TCP peer of every request, stamped before Next sees it
 * (docs/plans/offline-single-binary.md, Phase 4 threat model, point 4).
 *
 * There is no proxy in front of the binary: whatever `X-Forwarded-For`,
 * `Forwarded`, `X-Real-IP` … a request carries was written by its sender.
 * Next fills `X-Forwarded-For` from the socket only when the client sent none
 * (`??=` in next/dist/server/base-server.js), so on its own it trusts the
 * client. The offline start-up therefore wraps the `request` event of every
 * `http.Server` (the prototype's `emit`, so a server created before the
 * start-up ran is covered too) and, for each request:
 *
 * 1. deletes the client's forwarded headers and its copy of the stamp;
 * 2. sets the stamp (`x-openpairing-peer`) and `X-Forwarded-For` to the
 *    socket's remote address — except that a LOOPBACK peer keeps the
 *    `X-Forwarded-For` it sent (its first entry): this computer is the
 *    owner's, which reads the database anyway, and local clients (the e2e
 *    drivers) name a client per request that way for the rate limits. The
 *    stamp itself is always the socket's: every security decision reads it.
 *
 * So the request guard decides "loopback" by the socket, and every existing
 * reader of `X-Forwarded-For` (rate limits keyed by address: login,
 * registration, profile claim, kiosk submit, push follows, public search …)
 * reads the true peer in the profile without a change to any of them.
 * `X-Forwarded-Host` / `-Proto` / `-Port` are left for Next to fill from the
 * request itself (the `Host` header the guard checks, http).
 *
 * Offline profile only (called from `startup.ts`); idempotent.
 */
import http from "node:http";
import { isLoopbackAddress, normalizePeerAddress, PEER_HEADER } from "./request-guard";

/** Headers a client could use to claim another address or origin; deleted from every request. */
export const CLIENT_FORWARDED_HEADERS = [
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-forwarded-server",
  "forwarded",
  "x-real-ip",
  "x-client-ip",
  "cf-connecting-ip",
  "true-client-ip",
  "x-cluster-client-ip",
  "fastly-client-ip",
  PEER_HEADER,
] as const;

/** Rewrites one request's headers in place (exported for its test). */
export function stampPeer(req: Pick<http.IncomingMessage, "headers"> & { socket?: { remoteAddress?: string } | null }): void {
  const sent = req.headers["x-forwarded-for"];
  for (const name of CLIENT_FORWARDED_HEADERS) delete req.headers[name];
  const peer = normalizePeerAddress(req.socket?.remoteAddress) ?? "unknown";
  req.headers[PEER_HEADER] = peer;
  const claimed = (Array.isArray(sent) ? sent[0] : sent)?.split(",")[0]?.trim();
  req.headers["x-forwarded-for"] = isLoopbackAddress(peer) && claimed && /^[0-9a-fA-F.:]{2,45}$/.test(claimed) ? claimed : peer;
}

const INSTALLED = Symbol.for("openpairing.offline.peerStamp");

export function installPeerStamp(): void {
  const proto = http.Server.prototype as unknown as { emit: (event: string | symbol, ...args: unknown[]) => boolean; [INSTALLED]?: true };
  if (proto[INSTALLED]) return;
  const original = proto.emit;
  proto.emit = function emit(this: unknown, event: string | symbol, ...args: unknown[]): boolean {
    if (event === "request" || event === "checkContinue" || event === "checkExpectation" || event === "upgrade") {
      const req = args[0] as http.IncomingMessage | undefined;
      if (req && typeof req === "object" && req.headers) stampPeer(req);
    }
    return original.call(this, event, ...args);
  };
  proto[INSTALLED] = true;
}
