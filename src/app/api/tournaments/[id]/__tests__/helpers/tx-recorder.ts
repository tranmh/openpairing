/**
 * Statement-order recorder for route characterization tests
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0).
 *
 * The Issue 4 refactor moves code out of route handlers into `src/lib`. A move
 * must not reorder, add or drop a database statement: serialization retries and
 * the "re-check inside the transaction" guards depend on the exact sequence.
 * This helper replaces `@/lib/db` with a recording client and logs every call
 * in one flat list, so a test can snapshot the whole sequence:
 *
 *   db.round.findUnique {"include":["pairings"],"where":{...}}
 *   db.$transaction:begin
 *   tx.pairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"pr1"}}
 *   logAudit RESULT_ENTERED (tx)
 *   db.$transaction:commit
 *   syncTournamentStatus ["t1"]
 *
 * Usage in a test file:
 *
 *   vi.mock("@/lib/db", async () =>
 *     (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule());
 *   import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
 *
 *   beforeEach(() => {
 *     recorder.reset();
 *     recorder.on("round.findUnique", () => round);        // any scope
 *     recorder.on("tx.round.count", () => 0);              // transaction only
 *   });
 *
 * Unhandled calls are still recorded and resolve to `undefined`.
 *
 * Argument formatting: object keys are sorted (a harmless reordering of an
 * object literal must not fail a snapshot), `Date` values print as `<Date>`
 * (no wall-clock time in snapshots), and `select` / `include` print as their
 * sorted top-level key list (the full projection is noise for an ORDER test).
 */

type Handler = (...args: unknown[]) => unknown;

/** Answers a call no `on()` handler covers (an in-memory database, say). */
export type FallbackHandler = (scope: "db" | "tx", model: string, method: string, args: unknown[]) => unknown;

/** Called when an interactive transaction begins, commits or rolls back. */
export interface TransactionHooks {
  begin?: () => void;
  commit?: () => void;
  rollback?: () => void;
}

function normalize(value: unknown, key?: string): unknown {
  if (value instanceof Date) return "<Date>";
  if (typeof value === "function") return "<fn>";
  if (Array.isArray(value)) return value.map((v) => normalize(v));
  // Prisma.DbNull / JsonNull / AnyNull: keyless objects that print their name.
  if (value && typeof value === "object" && Object.keys(value).length === 0 && /^Prisma\.\w+Null$/.test(String(value))) {
    return `<${String(value)}>`;
  }
  if (value && typeof value === "object") {
    if (key === "select" || key === "include") {
      return Object.keys(value as Record<string, unknown>)
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .sort();
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v === undefined) continue;
      out[k] = normalize(v, k);
    }
    return out;
  }
  return value;
}

/** Stable, wall-clock-free JSON of a call argument. */
export function formatArg(value: unknown): string {
  if (value === undefined) return "";
  return JSON.stringify(normalize(value));
}

const TX_MARK = Symbol("recording-tx");

class Recorder {
  readonly log: string[] = [];
  /**
   * The options argument of every interactive `db.$transaction(fn, options)`,
   * in call order (`undefined` without one). Kept out of `log` so the
   * snapshots stay as they are.
   */
  readonly transactionOptions: unknown[] = [];
  private handlers = new Map<string, Handler>();
  private txSeq = 0;
  private fallbackHandler: FallbackHandler | null = null;
  private hooks: TransactionHooks = {};

  reset(): void {
    this.log.length = 0;
    this.transactionOptions.length = 0;
    this.handlers.clear();
    this.txSeq = 0;
    this.fallbackHandler = null;
    this.hooks = {};
  }

  /** Answer every call no `on()` handler covers (reset by `reset()`). */
  fallback(handler: FallbackHandler): this {
    this.fallbackHandler = handler;
    return this;
  }

  /** Observe interactive transactions (reset by `reset()`). */
  transactionHooks(hooks: TransactionHooks): this {
    this.hooks = hooks;
    return this;
  }

  /**
   * Behaviour of `<model>.<method>` (any scope) or `<scope>.<model>.<method>`
   * (`db` / `tx`). The scoped key wins.
   */
  on(key: string, handler: Handler): this {
    this.handlers.set(key, handler);
    return this;
  }

  /** Append a free-form entry (a mocked side effect such as `createAutoBackup`). */
  record(label: string, args?: unknown[]): void {
    this.log.push(args && args.length ? `${label} ${formatArg(args)}` : label);
  }

  /** True when `value` is a transaction client handed out by this recorder. */
  isTx(value: unknown): boolean {
    return Boolean(value && typeof value === "object" && (value as Record<symbol, unknown>)[TX_MARK]);
  }

  /** `logAudit` mock body: records the audit type and whether it ran on the tx. */
  recordAudit(args: unknown, client?: unknown): void {
    const type = (args as { type?: string } | undefined)?.type ?? "?";
    this.log.push(`logAudit ${type} (${this.isTx(client) ? "tx" : "no tx"})`);
  }

  private call(scope: string, model: string, method: string, args: unknown[]): unknown {
    this.log.push(`${scope}.${model}.${method} ${formatArg(args[0])}`.trimEnd());
    const handler =
      this.handlers.get(`${scope}.${model}.${method}`) ?? this.handlers.get(`${model}.${method}`);
    if (!handler && !this.fallbackHandler) return Promise.resolve(undefined);
    try {
      return Promise.resolve(
        handler ? handler(...args) : this.fallbackHandler!(scope as "db" | "tx", model, method, args),
      );
    } catch (err) {
      // A throwing handler is a failed statement: a rejected promise, as Prisma's.
      return Promise.reject(err);
    }
  }

  /**
   * Tagged-template `$queryRaw`: records `<scope>.$queryRaw <sql with ?> [values]`
   * (whitespace collapsed) and answers from the `<scope>.$queryRaw` /
   * `$queryRaw` handler, or with no rows.
   */
  private rawQuery(scope: "db" | "tx") {
    return (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown> => {
      const sql = strings.join("?").replace(/\s+/g, " ").trim();
      this.log.push(`${scope}.$queryRaw ${sql} ${formatArg(values)}`);
      const handler = this.handlers.get(`${scope}.$queryRaw`) ?? this.handlers.get("$queryRaw");
      return Promise.resolve(handler ? handler(sql, ...values) : []);
    };
  }

  /**
   * Tagged-template `$executeRaw` (a raw write, e.g. the round-1 rating
   * snapshot): records `<scope>.$executeRaw <sql with ?> [values]` and answers
   * from the `<scope>.$executeRaw` / `$executeRaw` handler, or 0 rows.
   */
  private rawExecute(scope: "db" | "tx") {
    return (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown> => {
      const sql = strings.join("?").replace(/\s+/g, " ").trim();
      this.log.push(`${scope}.$executeRaw ${sql} ${formatArg(values)}`);
      const handler = this.handlers.get(`${scope}.$executeRaw`) ?? this.handlers.get("$executeRaw");
      return Promise.resolve(handler ? handler(sql, ...values) : 0);
    };
  }

  private client(scope: "db" | "tx"): Record<string, unknown> {
    const models = new Map<string, unknown>();
    const target: Record<string | symbol, unknown> = {};
    if (scope === "tx") target[TX_MARK] = true;
    return new Proxy(target, {
      get: (_t, prop) => {
        if (prop === TX_MARK) return scope === "tx";
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop === "$transaction" && scope === "db") return this.transaction;
        if (prop === "$queryRaw") return this.rawQuery(scope);
        if (prop === "$executeRaw") return this.rawExecute(scope);
        if (!models.has(prop)) {
          models.set(
            prop,
            new Proxy(
              {},
              {
                get: (_m, method) =>
                  typeof method === "symbol" || method === "then"
                    ? undefined
                    : (...args: unknown[]) => this.call(scope, prop, method, args),
              },
            ),
          );
        }
        return models.get(prop);
      },
    }) as Record<string, unknown>;
  }

  private transaction = async (arg: unknown, options?: unknown): Promise<unknown> => {
    if (typeof arg !== "function") {
      this.log.push("db.$transaction:batch");
      return Promise.all(arg as Promise<unknown>[]);
    }
    this.transactionOptions.push(options);
    const n = ++this.txSeq;
    const label = n === 1 ? "db.$transaction" : `db.$transaction#${n}`;
    this.log.push(`${label}:begin`);
    this.hooks.begin?.();
    try {
      const result = await (arg as (tx: unknown) => Promise<unknown>)(this.client("tx"));
      this.log.push(`${label}:commit`);
      this.hooks.commit?.();
      return result;
    } catch (err) {
      this.log.push(`${label}:rollback`);
      this.hooks.rollback?.();
      throw err;
    }
  };

  /** The `db` export of the mocked `@/lib/db`. */
  readonly db = this.client("db");
}

/** One recorder per test file (vitest isolates module registries per file). */
export const recorder = new Recorder();

/** A log line's statement without its arguments (`tx.pairing.updateMany`). */
function statementOf(line: string): string {
  return line.split(" ")[0];
}

/**
 * The statements (arguments dropped) of the first interactive transaction,
 * from `db.$transaction:begin` through its `:commit` / `:rollback`. Pin this
 * slice for a lock-order / atomicity contract: reads before the transaction
 * may be added or merged without touching it. `[]` when no transaction ran.
 */
export function transactionStatements(log: readonly string[]): string[] {
  const statements = log.map(statementOf);
  const begin = statements.indexOf("db.$transaction:begin");
  if (begin < 0) return [];
  const end = statements.findIndex(
    (s, i) => i > begin && (s === "db.$transaction:commit" || s === "db.$transaction:rollback"),
  );
  return statements.slice(begin, end < 0 ? undefined : end + 1);
}

/** A Prisma model write method. */
const WRITE_METHOD = /^(?:create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)$/;

/**
 * Every write that did not run on a transaction client: `db.<model>.<write>`
 * and audit entries recorded `(no tx)`, as logged.
 */
export function writesOutsideTransaction(log: readonly string[]): string[] {
  return log.filter((line) => {
    const statement = statementOf(line);
    if (statement === "logAudit") return line.endsWith("(no tx)");
    if (statement === "db.$executeRaw") return true;
    const [scope, model, method] = statement.split(".");
    return scope === "db" && model !== undefined && method !== undefined && WRITE_METHOD.test(method);
  });
}

/** Factory result for `vi.mock("@/lib/db", ...)`. */
export function recordingDbModule(): { db: unknown } {
  return { db: recorder.db };
}
