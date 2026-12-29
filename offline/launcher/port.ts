/**
 * A free loopback port for the server (docs/plans/offline-single-binary.md,
 * Phase 2): the asked one (`--port`) or 3000, else the next free one.
 */
import net from "node:net";

export const DEFAULT_PORT = 3000;
export const PORT_SEARCH_SPAN = 100;

/** Whether `host:port` can be listened on right now. */
export function portIsFree(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

/**
 * The first free port from `start` on (at most `span` tried), or null. With
 * `strict` only `start` itself (an explicit `--port`).
 */
export async function findFreePort(
  start: number,
  host: string,
  { strict = false, span = PORT_SEARCH_SPAN, isFree = portIsFree } = {},
): Promise<number | null> {
  const last = strict ? start : Math.min(65535, start + span - 1);
  for (let port = start; port <= last; port += 1) {
    if (await isFree(port, host)) return port;
  }
  return null;
}
