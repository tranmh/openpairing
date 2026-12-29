/**
 * Harness of the route characterization suite
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0).
 *
 * Every test in this directory drives a real exported route handler with a
 * `Request` against the in-memory world (`./world.ts`) and pins, as a file
 * snapshot, what the request did:
 *
 * - the response (status + body);
 * - every database WRITE in order, with its client (`db.` / `tx.`), model,
 *   operation and arguments, and everything inside each transaction (its
 *   reads and lock statements included: they are the "re-check under the
 *   lock" contracts);
 * - the side effects, in the same ordered log: guards (`auth …`), audit
 *   entries (`logAudit (tx) {…}` with whether they ran on the transaction),
 *   auto-backups, notifications, cache revalidation, admin alerts.
 *
 * Reads OUTSIDE a transaction are not pinned: Issue 3 merges them (the same
 * Tournament row read three times, the rounds counted four times), and the
 * world answers them from its tables whatever their shape. They stay
 * available in `recorder.log` for a test that wants one.
 *
 * Wiring, in each test file (vi.mock is hoisted, so the factories import this
 * module lazily):
 *
 *   vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
 *   vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
 *   vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
 *   vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
 *   vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
 *   vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
 *   vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
 *
 *   beforeEach(() => resetWorld());
 */
import { vi } from "vitest";
import { recorder, formatArg } from "../helpers/tx-recorder";
import { World, world, type Row } from "./world";

export { world } from "./world";
export { recorder } from "../helpers/tx-recorder";
export type { Row };

// ── session ──

export const session = {
  /** The signed-in user (`null` = anonymous). */
  userId: "u1" as string | null,
};

// ── module factories ──

export function nextServerModule() {
  return {
    NextResponse: {
      json: (body: unknown, init?: { status?: number; headers?: unknown }) => ({
        body,
        status: init?.status ?? 200,
        ...(init?.headers ? { headers: init.headers } : {}),
      }),
    },
  };
}

export function dbModule() {
  return { db: recorder.db };
}

export function sessionModule() {
  return {
    resolveApiSession: vi.fn(async () =>
      session.userId
        ? { kind: "session", session: { user: { id: session.userId } }, authKind: "cookie" }
        : { kind: "anonymous" },
    ),
  };
}

/** `logAudit` recorded with its arguments and whether it got the transaction. */
export function auditModule(actual: Record<string, unknown>) {
  return {
    ...actual,
    logAudit: vi.fn(async (args: unknown, client?: unknown) => {
      recorder.record(`logAudit (${recorder.isTx(client) ? "tx" : "no tx"})`, [args]);
    }),
  };
}

export function backupModule(actual: Record<string, unknown>) {
  return {
    ...actual,
    createAutoBackup: vi.fn(async (...args: unknown[]) => {
      recorder.record("createAutoBackup", args);
      return "backup-1";
    }),
  };
}

export function notifyAdminModule() {
  return {
    notifyAdmin: vi.fn(async (...args: unknown[]) => {
      recorder.record("notifyAdmin", args);
    }),
  };
}

export function nextCacheModule() {
  const rec =
    (name: string) =>
    (...args: unknown[]) => {
      recorder.record(name, args);
    };
  return {
    revalidatePath: vi.fn(rec("revalidatePath")),
    revalidateTag: vi.fn(rec("revalidateTag")),
    unstable_cache: <T>(fn: T) => fn,
    unstable_noStore: () => undefined,
  };
}

/**
 * A module whose named exports are recorded and answered by `impl` (or
 * `undefined`): `vi.mock("@/lib/x", async (orig) => recordedModule(await orig(), ["f"]))`.
 * The first argument is dropped from the record when it is a transaction
 * client, and `(tx)` is appended instead.
 */
export function recordedModule(
  actual: Record<string, unknown>,
  names: string[],
  impl: Record<string, (...args: unknown[]) => unknown> = {},
) {
  const out: Record<string, unknown> = { ...actual };
  for (const name of names) {
    out[name] = vi.fn(async (...args: unknown[]) => {
      const onTx = recorder.isTx(args[0]);
      recorder.record(onTx ? `${name} (tx)` : name, onTx ? args.slice(1) : args);
      return impl[name] ? impl[name](...args) : undefined;
    });
  }
  return out;
}

// ── world ──

/** Fresh recorder + world, answered from the world, session `u1`. */
export function resetWorld(): World {
  recorder.reset();
  world.reset();
  session.userId = "u1";
  recorder.fallback((scope, model, method, args) => {
    const result = world.handle(scope, model, method, args);
    return result;
  });
  recorder.on("$queryRaw", (sql, ...values) => world.sql(sql as string, values));
  recorder.transactionHooks({
    begin: () => world.begin(),
    commit: () => world.commit(),
    rollback: () => world.rollback(),
  });
  return world;
}

// ── driving a handler ──

export interface CallOptions {
  method?: string;
  /** Path + query, e.g. `/api/tournaments/t1?ack=X`. */
  url?: string;
  /** JSON body (`undefined` = none; a string is sent as is). */
  body?: unknown;
  params: Record<string, string>;
  headers?: Record<string, string>;
}

export interface Answer {
  status: number;
  body: unknown;
}

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

export async function call(handler: unknown, opts: CallOptions): Promise<Answer> {
  const method = opts.method ?? "GET";
  const body =
    opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
  const req = new Request(`http://localhost${opts.url ?? "/api"}`, {
    method,
    body: method === "GET" || method === "HEAD" ? undefined : body,
    headers: { "content-type": "application/json", ...(opts.headers ?? {}) },
  });
  const res = (await (handler as Handler)(req, { params: Promise.resolve(opts.params) })) as Answer;
  return { status: res.status, body: res.body };
}

// ── the pinned trace ──

const READ = /^(?:findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|findMany|count|aggregate|groupBy)$/;

/** Ids made by `newRowId` (`src/lib/row-id.ts`): "c" + 24 base-36 characters. */
const ROW_ID = /\bc[0-9a-z]{24}\b/g;

export interface TraceOptions {
  /** Also keep reads outside transactions (default: dropped, see the header). */
  outsideReads?: boolean;
}

/**
 * The ordered log as pinned: reads outside transactions dropped, ids made by
 * `newRowId` replaced by `<rowId#n>` in order of first appearance.
 */
export function trace(opts: TraceOptions = {}): string[] {
  const out: string[] = [];
  let depth = 0;
  for (const line of recorder.log) {
    const statement = line.split(" ")[0];
    if (/^db\.\$transaction(#\d+)?:begin$/.test(statement)) depth++;
    const inTx = depth > 0;
    if (/^db\.\$transaction(#\d+)?:(commit|rollback)$/.test(statement)) depth--;
    if (!inTx && !opts.outsideReads) {
      const [scope, model, method] = statement.split(".");
      if (scope === "db" && model === "$queryRaw") continue;
      if (scope === "db" && method !== undefined && READ.test(method)) continue;
    }
    out.push(line);
  }
  const ids = new Map<string, string>();
  return out.map((l) => l.replace(ROW_ID, (id) => ids.get(id) ?? (ids.set(id, `<rowId#${ids.size + 1}>`), ids.get(id)!)));
}

/** The response and the trace: the value each characterization pins. */
export async function characterize(handler: unknown, opts: CallOptions, traceOpts?: TraceOptions) {
  const answer = await call(handler, opts);
  return { status: answer.status, body: normalizeBody(answer.body), log: trace(traceOpts) };
}

function normalizeBody(body: unknown): unknown {
  const text = formatArg(body);
  return text === "" ? undefined : JSON.parse(text.replace(ROW_ID, "<rowId>"));
}

/** Lines of the trace whose statement starts with one of `prefixes`. */
export function linesOf(log: string[], ...prefixes: string[]): string[] {
  return log.filter((l) => prefixes.some((p) => l.startsWith(p)));
}
