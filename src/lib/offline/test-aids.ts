/**
 * Test aids of the offline profile — not part of the product
 * (docs/plans/offline-single-binary.md, finding 2). Loaded by the adapter
 * only when one of the variables of `test-aids-config.ts` is set, and refused
 * there in production.
 *
 * The socket server multiplexes its clients onto PGlite's one session. On its
 * own it takes only PGlite's query lock (`runExclusive`), not the transaction
 * lock the app's transactions hold (Prisma's interactive transactions are
 * `pglite.transaction()`, finding 13): a helper's statement could run inside
 * an open app transaction — and be rolled back or committed with it.
 * `serialisedWithTransactions` gives the server a view of the instance whose
 * `runExclusive` waits for the transaction lock first, so every socket
 * statement runs between the app's transactions. Still not a way to share the
 * database: a socket client's own BEGIN … COMMIT spans several statements,
 * and an app transaction may start between them (the e2e helpers send single
 * statements only).
 *
 * `@electric-sql/pglite-socket` is a dev dependency. It is imported by a name
 * the bundler does not follow, so no build traces it into `.next/standalone`;
 * outside a development checkout it is simply not there.
 */
import type { PGlite } from "@electric-sql/pglite";
import { testAidsConfig } from "./test-aids-config";

const SOCKET_PACKAGE = "@electric-sql/pglite-socket";

interface SocketServer {
  start(): Promise<void>;
}
type SocketModule = {
  PGLiteSocketServer: new (o: { db: PGlite; port: number; host: string; maxConnections: number }) => SocketServer;
};

/** Starts the requested aids that need the instance (the socket). */
export async function startTestAids(pg: PGlite): Promise<void> {
  const { socketPort } = testAidsConfig();
  if (socketPort === null) return;
  const spec = SOCKET_PACKAGE;
  const { PGLiteSocketServer } = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ spec)) as SocketModule;
  const server = new PGLiteSocketServer({
    db: serialisedWithTransactions(pg),
    port: socketPort,
    host: "127.0.0.1",
    maxConnections: 100,
  });
  await server.start();
  console.warn(`[offline] TEST AID: PGlite socket on 127.0.0.1:${socketPort}`);
}

/** The PGlite internals `serialisedWithTransactions` uses (public members of PGlite 0.6.3). */
interface ExclusiveRunner {
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
  _runExclusiveTransaction<T>(fn: () => Promise<T>): Promise<T>;
}

/**
 * The instance as the socket server should see it: `runExclusive` (the
 * server's per-statement lock) first waits for PGlite's transaction lock, so
 * no socket statement runs inside an open app transaction.
 */
export function serialisedWithTransactions<P extends object>(pg: P): P {
  const runner = pg as unknown as ExclusiveRunner;
  return new Proxy(pg, {
    get(target, prop) {
      if (prop === "runExclusive") {
        return <T>(fn: () => Promise<T>) => runner._runExclusiveTransaction(() => runner.runExclusive(fn));
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

type Queryable = Record<"queryRaw" | "executeRaw", (q: { sql: string }) => Promise<unknown>>;

/**
 * A query outside a transaction that waits longer than the threshold is most
 * likely queued behind an open interactive transaction. Logs its SQL and the
 * caller's stack. (The client wrapper's `QueryInsideTransactionError` catches
 * the self-wait case at once; this one shows the slow queue.)
 */
export function traceSlowTopLevelQueries(adapter: object): void {
  const { traceSlowMs } = testAidsConfig();
  if (traceSlowMs === null) return;
  const target = adapter as Queryable;
  for (const method of ["queryRaw", "executeRaw"] as const) {
    const original = target[method].bind(adapter);
    target[method] = async (query) => {
      const stack = new Error("trace").stack;
      const timer = setTimeout(() => {
        console.warn(`[offline] SLOW_TOP_LEVEL_QUERY >${traceSlowMs}ms: ${query.sql.slice(0, 200)}\n${stack}`);
      }, traceSlowMs);
      try {
        return await original(query);
      } finally {
        clearTimeout(timer);
      }
    };
  }
}
