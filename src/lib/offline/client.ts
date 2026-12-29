/**
 * The Prisma client of the offline profile, wrapped for PGlite's one session
 * (docs/plans/offline-single-binary.md, "Phase 0 result", findings 3 and 4).
 *
 * PGlite runs one transaction at a time. Two consequences the hosted
 * PostgreSQL pool never shows:
 *
 * 1. A second transaction queues behind a long one. Prisma gives up on the
 *    wait after `maxWait` (2 s default; 10 s in `src/lib/tx-policy.ts`) while
 *    a restore or a copy may hold the session for up to its 120 s `timeout`.
 *    The wrapper raises every interactive transaction's `maxWait` to
 *    `OFFLINE_TX_MAX_WAIT_MS`, above the longest timeout of the policy. The
 *    `timeout` is left as the caller set it.
 * 2. A query on the global `db` issued from inside an open interactive
 *    transaction callback waits for that transaction — which waits for the
 *    callback: it hangs until the timeout. On PostgreSQL it would simply run
 *    on a second connection. The wrapper marks every callback with an
 *    `AsyncLocalStorage` scope; touching a model or a raw-query method of the
 *    global client inside an open scope throws `QueryInsideTransactionError`
 *    at once, naming the call site and where the transaction was opened. Pass
 *    the transaction client (`tx`) instead.
 *
 * Only `src/lib/db.ts`'s offline branch calls `wrapOfflineClient`. The module
 * has no top-level effect: nothing is created before that call, so the hosted
 * profile, which never calls it, runs exactly as before. The returned value is
 * the same client behind a `Proxy`, typed as the client it wraps.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@/generated/prisma/client";
import { ROUND_WRITE_TX, TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type DriverAdapterFactory = NonNullable<ConstructorParameters<typeof PrismaClient>[0]["adapter"]>;

/**
 * The driver adapter factory of the offline profile: PGlite, loaded on
 * Prisma's first connect (a dynamic import), so building the client loads
 * neither PGlite nor its adapter.
 */
export function offlineAdapterFactory(): DriverAdapterFactory {
  return {
    provider: "postgres",
    adapterName: "@electric-sql/pglite",
    connect: async () => (await import("./prisma-adapter")).connectOfflineAdapter(),
  };
}

/**
 * The offline profile's client, built by `src/lib/db.ts` in place of the
 * `PrismaPg` one: the PGlite adapter (lazy) and the wrapper below.
 */
export function createOfflinePrismaClient<C extends object, O>(
  Client: new (options: { adapter: DriverAdapterFactory; omit: O }) => C,
  omit: O,
): C {
  // `omit`: the same global omit as the hosted client (`SYNC_COLUMNS_OMIT`, finding 51).
  return wrapOfflineClient(new Client({ adapter: offlineAdapterFactory(), omit }));
}

/** Above the longest `timeout` of the transaction policy, so a queued writer outwaits it. */
export const OFFLINE_TX_MAX_WAIT_MS = Math.max(ROUND_WRITE_TX.timeout, TOURNAMENT_WRITE_TX.timeout) + 10_000;

/** The raw-query / transaction methods of the client: each issues a top-level query. */
const TOP_LEVEL_QUERY_METHODS = new Set([
  "$transaction",
  "$queryRaw",
  "$queryRawUnsafe",
  "$queryRawTyped",
  "$executeRaw",
  "$executeRawUnsafe",
  "$runCommandRaw",
]);

interface TransactionScope {
  /** False once the transaction settled (work the callback left behind may run later). */
  open: boolean;
  /** Where `$transaction` was called. */
  openedAt: string;
}

export class QueryInsideTransactionError extends Error {
  constructor(
    readonly member: string,
    readonly openedAt: string,
    readonly calledAt: string,
  ) {
    super(
      `[offline] db.${member} was used inside an open interactive transaction. ` +
        "PGlite has one session: this query would wait for the transaction, and the transaction for it. " +
        "Pass the transaction client (tx) to the code that issues it.\n" +
        `  query issued at: ${calledAt}\n  transaction opened at: ${openedAt}`,
    );
    this.name = "QueryInsideTransactionError";
  }
}

/** The first stack frame outside this module (and outside node internals). */
export function callSite(stack: string | undefined): string {
  const frames = (stack ?? "").split("\n").slice(1).map((l) => l.trim());
  const outside = frames.find(
    (f) => f.startsWith("at ") && !f.includes("offline/client") && !f.includes("node:internal") && !f.includes("(native)"),
  );
  return outside ? outside.slice(3) : "(unknown)";
}

/** A Prisma model delegate (`db.player`, …): an object with the query methods. */
function isModelDelegate(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { findMany?: unknown }).findMany === "function" &&
    typeof (value as { findFirst?: unknown }).findFirst === "function"
  );
}

type TransactionFn = (arg: unknown, options?: Record<string, unknown>) => Promise<unknown>;

/** The options of an interactive transaction, with `maxWait` raised to the offline floor. */
export function offlineTransactionOptions(options: Record<string, unknown> | undefined): Record<string, unknown> {
  const given = typeof options?.maxWait === "number" ? options.maxWait : 0;
  return { ...options, maxWait: Math.max(given, OFFLINE_TX_MAX_WAIT_MS) };
}

/** Wraps the offline profile's Prisma client; see the module comment. */
export function wrapOfflineClient<T extends object>(client: T): T {
  const scopes = new AsyncLocalStorage<TransactionScope>();

  const transaction = (original: TransactionFn): TransactionFn =>
    function offlineTransaction(arg, options) {
      // The batch form (`$transaction([...])`) runs no callback: nothing to mark.
      if (typeof arg !== "function") return original(arg, options);
      const scope: TransactionScope = { open: true, openedAt: callSite(new Error().stack) };
      const settled = scopes.run(scope, () => original(arg, offlineTransactionOptions(options)));
      return Promise.resolve(settled).finally(() => {
        scope.open = false;
      });
    };

  return new Proxy(client, {
    get(target, prop) {
      // The client itself as receiver: its getters and methods never see the proxy.
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof prop !== "string") return value;
      const scope = scopes.getStore();
      if (scope?.open && (TOP_LEVEL_QUERY_METHODS.has(prop) || isModelDelegate(value))) {
        throw new QueryInsideTransactionError(prop, scope.openedAt, callSite(new Error().stack));
      }
      if (prop === "$transaction" && typeof value === "function") {
        return transaction((value as TransactionFn).bind(target));
      }
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
